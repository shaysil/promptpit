// Test support: describes a table the same way from the live database (pg catalogs) and from its Drizzle definition,
// so a test can assert the typed schema and the applied SQL agree (PLAN M2.3 fix round 1, item 10).
// Compared: columns (type, NOT NULL, whether there is a default and, for literal defaults, its value), primary key,
// unique constraints, foreign keys (columns, target, ON DELETE / ON UPDATE) and indexes (name, uniqueness, method,
// columns, partial or not). Not compared: constraint names, CHECK constraints, index INCLUDE columns and the SQL text of
// expression defaults and partial-index predicates.
import { type SQL } from 'drizzle-orm'
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core'
import type { Pool } from 'pg'

export interface ColumnShape {
  name: string
  type: string
  notNull: boolean
  /** undefined: no default. null: a default whose value isn't compared (an expression such as now()). */
  default: string | null | undefined
}

export interface TableShape {
  columns: ColumnShape[]
  primaryKey: string[]
  uniques: string[][]
  foreignKeys: { columns: string[]; table: string; foreignColumns: string[]; onDelete: string; onUpdate: string }[]
  indexes: { name: string; unique: boolean; method: string; columns: string[]; partial: boolean }[]
}

const byJson = <T>(items: T[]) => [...items].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))

const normalizeType = (type: string) =>
  type
    .replace(/^varchar/, 'character varying')
    .replace(/^char\(/, 'character(')
    .replace(/^timestamp(\(\d+\))? with time zone$/, 'timestamp with time zone')
    .replace(/^timestamp(\(\d+\))?$/, 'timestamp without time zone')
    .replace(/^int$/, 'integer')

const ACTIONS: Record<string, string> = { a: 'no action', r: 'restrict', c: 'cascade', n: 'set null', d: 'set default' }
const action = (value: string | undefined) => (value ?? 'no action').toLowerCase()

/** `'x'::text` -> `x`, `0` -> `0`. Anything else is returned as written. */
const defaultText = (expr: string) => {
  const bare = expr.replace(/::[a-z_ ]+(\[\])?$/i, '')
  const quoted = /^'(.*)'$/s.exec(bare)
  return quoted ? quoted[1].replaceAll("''", "'") : bare
}

export async function describeDbTable(pool: Pool, table: string): Promise<TableShape> {
  const regclass = `public."${table}"` // quoted: `user` is a reserved word
  const columns = await pool.query<{ name: string; type: string; notNull: boolean; hasDefault: boolean; expr: string | null }>(
    `SELECT a.attname::text AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS "notNull",
            (a.atthasdef OR a.attidentity <> '') AS "hasDefault", pg_get_expr(d.adbin, d.adrelid) AS expr
     FROM pg_attribute a
     LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1`,
    [regclass],
  )
  const constraints = await pool.query<{
    kind: string
    columns: string[]
    table: string
    foreignColumns: string[] | null
    del: string
    upd: string
  }>(
    `SELECT c.contype AS kind, c.confrelid::regclass::text AS table, c.confdeltype AS del, c.confupdtype AS upd,
            (SELECT array_agg(a.attname::text ORDER BY k.ord)
               FROM unnest(c.conkey) WITH ORDINALITY AS k(num, ord)
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num) AS columns,
            (SELECT array_agg(a.attname::text ORDER BY k.ord)
               FROM unnest(c.confkey) WITH ORDINALITY AS k(num, ord)
               JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num) AS "foreignColumns"
     FROM pg_constraint c WHERE c.conrelid = $1::regclass AND c.contype IN ('p', 'u', 'f')`,
    [regclass],
  )
  const indexes = await pool.query<{ name: string; unique: boolean; method: string; partial: boolean; columns: string[] }>(
    `SELECT i.relname::text AS name, x.indisunique AS "unique", am.amname::text AS method,
            x.indpred IS NOT NULL AS partial,
            (SELECT array_agg(CASE WHEN k.attnum = 0 THEN '<expression>' ELSE a.attname::text END ORDER BY k.ord)
               FROM unnest(x.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
               LEFT JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.attnum) AS columns
     FROM pg_index x
     JOIN pg_class i ON i.oid = x.indexrelid
     JOIN pg_am am ON am.oid = i.relam
     WHERE x.indrelid = $1::regclass
       AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = x.indexrelid AND c.conrelid = x.indrelid)`,
    [regclass],
  )
  return {
    columns: columns.rows.map((row) => ({
      name: row.name,
      type: row.type,
      notNull: row.notNull,
      default: row.hasDefault ? (row.expr === null ? null : defaultText(row.expr)) : undefined,
    })),
    primaryKey: constraints.rows.find((row) => row.kind === 'p')?.columns ?? [],
    uniques: byJson(constraints.rows.filter((row) => row.kind === 'u').map((row) => row.columns)),
    foreignKeys: byJson(
      constraints.rows
        .filter((row) => row.kind === 'f')
        .map((row) => ({
          columns: row.columns,
          table: row.table.replace(/^"(.*)"$/, "$1"), // regclass quotes a reserved word such as "user"
          foreignColumns: row.foreignColumns ?? [],
          onDelete: ACTIONS[row.del] ?? row.del,
          onUpdate: ACTIONS[row.upd] ?? row.upd,
        })),
    ),
    indexes: byJson(indexes.rows),
  }
}

export function describeDrizzleTable(table: PgTable): TableShape {
  const config = getTableConfig(table)
  const columns = config.columns.map((column): ColumnShape => {
    const dbDefault = column.default !== undefined || column.generated !== undefined || column.generatedIdentity !== undefined
    const literal = typeof column.default === 'string' || typeof column.default === 'number' || typeof column.default === 'boolean'
    return {
      name: column.name,
      type: normalizeType(column.getSQLType()),
      notNull: column.notNull,
      default: !dbDefault ? undefined : literal ? String(column.default) : null,
    }
  })
  const compositePk = config.primaryKeys[0]?.columns.map((column) => column.name)
  const primaryKey = compositePk ?? config.columns.filter((column) => column.primary).map((column) => column.name)
  const uniques = [
    ...config.uniqueConstraints.map((constraint) => constraint.columns.map((column) => column.name)),
    ...config.columns.filter((column) => column.isUnique).map((column) => [column.name]),
  ]
  const foreignKeys = config.foreignKeys.map((fk) => {
    const ref = fk.reference()
    return {
      columns: ref.columns.map((column) => column.name),
      table: getTableConfig(ref.foreignTable).name,
      foreignColumns: ref.foreignColumns.map((column) => column.name),
      onDelete: action(fk.onDelete),
      onUpdate: action(fk.onUpdate),
    }
  })
  const indexes = config.indexes.map(({ config: index }) => ({
    name: index.name ?? '',
    unique: index.unique,
    method: index.method ?? 'btree',
    columns: index.columns.map((column) => ('name' in column ? (column.name as string) : '<expression>')),
    partial: (index.where as SQL | undefined) !== undefined,
  }))
  return { columns, primaryKey, uniques: byJson(uniques), foreignKeys: byJson(foreignKeys), indexes: byJson(indexes) }
}

/**
 * Makes `actual` and `expected` directly comparable: columns sorted by name, and a default whose value Drizzle
 * doesn't spell out (an expression) is compared by presence only.
 */
export function comparable(actual: TableShape, expected: TableShape): { actual: TableShape; expected: TableShape } {
  const byName = (columns: ColumnShape[]) => [...columns].sort((a, b) => (a.name < b.name ? -1 : 1))
  const expectedColumns = byName(expected.columns)
  const actualColumns = byName(actual.columns).map((column) => {
    const wanted = expectedColumns.find((candidate) => candidate.name === column.name)
    return wanted?.default === null && column.default !== undefined ? { ...column, default: null } : column
  })
  return { actual: { ...actual, columns: actualColumns }, expected: { ...expected, columns: expectedColumns } }
}
