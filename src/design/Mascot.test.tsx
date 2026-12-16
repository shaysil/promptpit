import type { ComponentProps } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Mascot as LazyMascot, PIT_EXPRESSIONS, pitHeight, pitViewBox, type PitExpression } from './Mascot'
import MascotStill from './MascotStill'
import { PIT_FIXED_COLORS } from './mascotColors'
import sourceWaveCard from '../../docs/design/mascot/pit-themed.svg?raw'
import sourceWave from '../../docs/design/mascot/pit-wave-themed.svg?raw'
import sourceRest from '../../docs/design/mascot/pit-rest-themed.svg?raw'
import sourceOffline from '../../docs/design/mascot/pit-offline-themed.svg?raw'
import sourceError from '../../docs/design/mascot/pit-error-themed.svg?raw'
import sourceLost from '../../docs/design/mascot/pit-lost-themed.svg?raw'
import sourceThinking from '../../docs/design/mascot/pit-thinking-themed.svg?raw'
import sourceWalk from '../../docs/design/mascot/pit-walk-themed.svg?raw'
import walkCss from './mascot-walk.css?raw'

// SIGN-IN.md §5 and MASCOT.md §2: Pit's colours come from the tokens, apart from the shapes that sit on Pit's own white.
const TOKEN_COLORS = [
  'var(--ink)',
  'var(--brand-text)',
  'var(--brand-line)',
  'var(--brand-soft)',
  'var(--brand)',
  'var(--tint-mint)',
  'var(--tint-blush)',
  'var(--on-tint)',
]
const FIXED_COLORS = ['#FFFFFF', '#212121', '#FADFD8', '#D9DEE3']
const [WHITE, FEATURE, CHEEK, CARD_LINE] = FIXED_COLORS as [string, string, string, string]

/** The seven still expressions; `walk` is the one animated Pit and has its own describe at the end. */
type Still = Exclude<PitExpression, 'walk'>
const EXPRESSIONS: Still[] = ['wave-card', 'wave', 'rest', 'offline', 'error', 'lost', 'thinking']

const SOURCES: Record<Still, string> = {
  'wave-card': sourceWaveCard,
  wave: sourceWave,
  rest: sourceRest,
  offline: sourceOffline,
  error: sourceError,
  lost: sourceLost,
  thinking: sourceThinking,
}

/** Pit as the app draws it, with the still expressions drawn at once: `Mascot` loads them on first use (see the last describe). */
function Mascot(props: ComponentProps<typeof LazyMascot>) {
  return props.expression === 'walk' ? <LazyMascot {...props} /> : <MascotStill {...props} expression={props.expression} />
}

const SHAPE_TAGS = new Set(['path', 'circle', 'ellipse', 'rect'])

/** The shapes under an element in document order. (jsdom's `querySelectorAll('path, circle, ...')` groups by tag, not by position.) */
function shapes(root: Element): Element[] {
  return [...root.getElementsByTagName('*')].filter((el) => SHAPE_TAGS.has(el.localName))
}

function paints(svg: Element): string[] {
  return [...svg.querySelectorAll('*')].flatMap((el) =>
    ['fill', 'stroke'].map((attr) => el.getAttribute(attr)).filter((v): v is string => v !== null),
  )
}

/** One line per shape: its tag and its own fill and stroke, e.g. `circle fill=var(--ink)`. Sorted, so a count is exact. */
function signature(el: Element): string {
  const fill = el.getAttribute('fill')
  const stroke = el.getAttribute('stroke')
  return [el.tagName.toLowerCase(), fill !== null ? `fill=${fill}` : '', stroke !== null ? `stroke=${stroke}` : '']
    .filter(Boolean)
    .join(' ')
}

function shapesIn(root: Element | null, skip?: string): string[] {
  if (!root) return []
  return shapes(root).filter((el) => !skip || !el.closest(skip)).map(signature).sort()
}

const times = (n: number, value: string) => Array.from({ length: n }, () => value)

function renderPit(expression: PitExpression, props: { size?: number; extras?: boolean } = {}) {
  const { container } = render(<Mascot expression={expression} size={props.size ?? 360} extras={props.extras} />)
  return container.querySelector('svg')!
}

const group = (svg: Element, name: string) => svg.querySelector(`[data-pit="${name}"]`)

// What each expression draws in its own groups (the shared groups are checked separately).
const ARM = 'path fill=none stroke=var(--ink)'
const HAND = 'circle fill=var(--ink)'
const WIFI_PATHS = times(7, 'path')

interface Layout {
  face: string[]
  armsBehind: string[]
  /** The front arm only; the card (wave-card) is its own group. */
  armsFront: string[]
  /** The shapes of the extras group (the wifi badge counts its icon's seven paths); `null` when there is no group. */
  extras: string[] | null
}

const SMILE_FACE = [
  ...times(2, `ellipse fill=${FEATURE}`),
  ...times(2, `circle fill=${WHITE}`),
  ...times(2, `ellipse fill=${CHEEK}`),
  `path fill=none stroke=${FEATURE}`,
]
const WORRIED_FACE = [
  ...times(2, `circle fill=${FEATURE}`),
  ...times(2, `circle fill=${WHITE}`),
  `path fill=none stroke=${FEATURE}`,
  ...times(2, `ellipse fill=${CHEEK}`),
  `ellipse fill=${FEATURE}`,
]

const LAYOUT: Record<Still, Layout> = {
  'wave-card': {
    face: SMILE_FACE,
    armsBehind: [ARM, HAND],
    armsFront: [ARM, HAND],
    extras: ['circle fill=var(--brand)', `path fill=${WHITE}`, 'circle fill=var(--tint-mint)', 'path fill=var(--on-tint)'],
  },
  wave: { face: SMILE_FACE, armsBehind: [ARM, HAND], armsFront: [ARM, HAND], extras: null },
  rest: {
    // Closed eyes and the mouth are two stroked paths.
    face: [...times(2, `path fill=none stroke=${FEATURE}`), ...times(2, `ellipse fill=${CHEEK}`)],
    armsBehind: [ARM, HAND],
    armsFront: [ARM, HAND],
    extras: times(2, 'path fill=none stroke=var(--brand-text)'),
  },
  offline: {
    face: WORRIED_FACE,
    armsBehind: [ARM, HAND],
    armsFront: [ARM, HAND],
    extras: ['circle fill=var(--tint-blush)', ...WIFI_PATHS],
  },
  error: { face: WORRIED_FACE, armsBehind: [ARM, HAND], armsFront: [ARM, HAND], extras: null },
  lost: {
    face: [
      ...times(2, `ellipse fill=${FEATURE}`),
      ...times(2, `circle fill=${WHITE}`),
      ...times(2, `ellipse fill=${CHEEK}`),
      `path fill=none stroke=${FEATURE}`,
    ],
    armsBehind: [ARM, HAND],
    armsFront: [ARM, HAND],
    extras: ['path fill=none stroke=var(--brand-text)', 'circle fill=var(--brand-text)'],
  },
  thinking: {
    // Glancing eyes with highlights, two brows in one path, cheeks and the slanted mouth.
    face: [
      ...times(2, `ellipse fill=${FEATURE}`),
      ...times(2, `circle fill=${WHITE}`),
      `path fill=none stroke=${FEATURE}`,
      ...times(2, `ellipse fill=${CHEEK}`),
      `path fill=none stroke=${FEATURE}`,
    ],
    armsBehind: [ARM, HAND],
    armsFront: [ARM, HAND],
    // Two trail dots, the cloud, its three dots.
    extras: [
      ...times(2, 'circle fill=var(--brand-line)'),
      'rect fill=var(--brand-soft) stroke=var(--brand-line)',
      ...times(3, 'circle fill=var(--brand-text)'),
    ],
  },
}

describe('Mascot (Pit)', () => {
  it('renders at the given width with the height of the 360 x 370 viewBox', () => {
    const { container } = render(<Mascot size={500} />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('viewBox', '0 0 360 370')
    expect(svg).toHaveAttribute('width', '500')
    expect(Number(svg.getAttribute('height'))).toBeCloseTo((500 * 370) / 360, 2)
  })

  it('keeps the ratio at a small size', () => {
    const { container } = render(<Mascot size={150} />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('width', '150')
    expect(Number(svg.getAttribute('height'))).toBeCloseTo((150 * 370) / 360, 2)
  })

  it('has the seven still expressions, wave-card first, then walk', () => {
    expect([...PIT_EXPRESSIONS]).toEqual([...EXPRESSIONS, 'walk'])
  })

  it('wave-card is the default expression', () => {
    const { container } = render(<Mascot size={200} />)
    expect(container.querySelector('svg')).toHaveAttribute('data-expression', 'wave-card')
  })

  it('merges a className onto the svg', () => {
    const { container } = render(<Mascot size={200} className="shrink-0" />)
    expect(container.querySelector('svg')).toHaveClass('shrink-0')
  })

  it('the fixed colours live in src/design as named constants', () => {
    expect(Object.values(PIT_FIXED_COLORS).sort()).toEqual([...FIXED_COLORS].sort())
  })

  describe.each(EXPRESSIONS)('%s', (expression) => {
    it('is decorative: aria-hidden, not focusable, with no title or role', () => {
      const svg = renderPit(expression, { size: 200 })
      expect(svg).toHaveAttribute('data-expression', expression)
      expect(svg).toHaveAttribute('aria-hidden', 'true')
      expect(svg).toHaveAttribute('focusable', 'false')
      expect(svg).not.toHaveAttribute('role')
      expect(svg.querySelector('title')).toBeNull()
    })

    it('has no embedded content-credentials metadata', () => {
      const svg = renderPit(expression, { extras: true })
      expect(svg.querySelector('metadata')).toBeNull()
      expect(svg.outerHTML).not.toContain('c2pa')
    })

    it('draws the shared parts with the right token on each: shadow, feet, body, antenna, head', () => {
      const svg = renderPit(expression, { extras: true })
      expect(signature(group(svg, 'shadow')!)).toBe('ellipse fill=var(--brand-line)')
      expect(shapesIn(group(svg, 'feet'))).toEqual(times(2, 'ellipse fill=var(--ink)'))
      expect(signature(group(svg, 'body')!)).toBe('rect fill=var(--ink)')
      expect(shapesIn(group(svg, 'antenna'))).toEqual(['circle fill=var(--brand-text)', 'path fill=none stroke=var(--ink)'])
      // The antenna tip is the circle, the stalk is the stroked path.
      expect(group(svg, 'antenna')!.querySelector('circle')).toHaveAttribute('fill', 'var(--brand-text)')
      expect(group(svg, 'antenna')!.querySelector('path')).toHaveAttribute('stroke', 'var(--ink)')
      expect(signature(group(svg, 'head')!)).toBe(`circle fill=${WHITE} stroke=var(--ink)`)
    })

    it('draws its face, its arms and its extra: every shape counted, every paint a token or a fixed colour', () => {
      const svg = renderPit(expression, { extras: true })
      const expected = LAYOUT[expression]
      expect(shapesIn(group(svg, 'face'))).toEqual([...expected.face].sort())
      expect(shapesIn(group(svg, 'arms-behind'))).toEqual([...expected.armsBehind].sort())
      expect(shapesIn(group(svg, 'arms-front'), '[data-pit="card"]')).toEqual([...expected.armsFront].sort())
      if (expected.extras === null) expect(group(svg, 'extras')).toBeNull()
      else expect(shapesIn(group(svg, 'extras'))).toEqual([...expected.extras].sort())

      // Every other paint in the drawing is in the allowed sets, and nothing hides in a style attribute or a class.
      for (const value of paints(svg).filter((v) => v !== 'none')) {
        expect([...TOKEN_COLORS, ...FIXED_COLORS], value).toContain(value)
      }
      expect(svg.querySelectorAll('[style]')).toHaveLength(0)
    })

    it('has all eight groups in drawing order, with the extras first and the front arm last', () => {
      const svg = renderPit(expression, { extras: true })
      const order = [...svg.children].map((el) => el.getAttribute('data-pit'))
      const hasExtras = LAYOUT[expression].extras !== null
      expect(order).toEqual([
        'shadow',
        ...(hasExtras ? ['extras'] : []),
        'arms-behind',
        'feet',
        'body',
        'antenna',
        'head',
        'face',
        'arms-front',
      ])
    })

    it('is never mirrored: no transform on the drawing, no rtl: class, never scale(-1), in right-to-left too', () => {
      const { container } = render(
        <div dir="rtl" lang="he">
          <Mascot expression={expression} size={360} extras />
        </div>,
      )
      const svg = container.querySelector('svg')!
      expect(svg).not.toHaveAttribute('transform')
      expect(svg.getAttribute('class') ?? '').not.toMatch(/rtl:|scale-x/)
      expect(svg.getAttribute('style') ?? '').not.toMatch(/scale|transform/)
      // Only the shapes' own transforms exist (the card tilt, the heart, the wifi icon's position): never scale(-1).
      for (const el of svg.querySelectorAll('[transform]')) {
        expect(el.getAttribute('transform')).not.toMatch(/scale\(\s*-/)
      }
    })

    it('has no animation', () => {
      const svg = renderPit(expression, { extras: true })
      expect(svg.querySelector('animate, animateTransform, animateMotion, set, style')).toBeNull()
      expect(svg.outerHTML).not.toMatch(/animation|transition/)
    })
  })

  describe('faithful to its themed SVG, element by element', () => {
    const GEOMETRY = ['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height']
    const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']

    /** The nearest value of an attribute on the element or an ancestor (below the root). A stroked path with no fill is `none`. */
    function effective(el: Element, attr: string, root: Element): string | undefined {
      for (let node: Element | null = el; node && node !== root; node = node.parentElement) {
        const value = node.getAttribute(attr)
        if (value !== null) return value
      }
      if (attr === 'fill' && el.tagName.toLowerCase() === 'path' && effective(el, 'stroke', root) !== undefined) return 'none'
      return undefined
    }

    /** The transforms of the element and its ancestors, outermost first. */
    function transforms(el: Element, root: Element): string[] {
      const list: string[] = []
      for (let node: Element | null = el; node && node !== root; node = node.parentElement) {
        const value = node.getAttribute('transform')
        if (value !== null) list.unshift(value)
      }
      return list
    }

    function describeShape(el: Element, root: Element) {
      return {
        tag: el.tagName.toLowerCase(),
        geometry: GEOMETRY.map((attr) => el.getAttribute(attr)),
        paint: PAINT.map((attr) => effective(el, attr, root)),
        transforms: transforms(el, root),
      }
    }

    // The wifi badge's icon is drawn in the source as a transformed group of lucide's paths; the component renders lucide's own
    // WifiOff in a nested svg at the same place and size. Everything else is compared one to one.
    const WIFI_SOURCE = 'g[transform^="translate(297 49)"]'

    it.each(EXPRESSIONS)('%s: every shape of the source is drawn in the same order with the same geometry, paint and transform', (expression) => {
      const doc = new DOMParser().parseFromString(SOURCES[expression], 'image/svg+xml')
      const sourceRoot = doc.documentElement
      expect(sourceRoot.tagName).toBe('svg')
      const sourceShapes = shapes(sourceRoot).filter((el) => !el.closest(WIFI_SOURCE))

      const svg = renderPit(expression, { extras: true })
      const drawn = shapes(svg).filter((el) => !el.closest('svg svg'))

      expect(drawn.map((el) => describeShape(el, svg))).toEqual(sourceShapes.map((el) => describeShape(el, sourceRoot)))
    })

    it('offline: the badge is lucide WifiOff, the same seven paths as the source, in --on-tint at the same place and size', () => {
      const doc = new DOMParser().parseFromString(SOURCES.offline, 'image/svg+xml')
      const wifi = doc.documentElement.querySelector(WIFI_SOURCE)!
      const sourcePaths = [...wifi.querySelectorAll('path')].map((p) => p.getAttribute('d'))
      expect(sourcePaths).toHaveLength(7)
      // The source: translate(297 49) scale(1.42) on a 24 unit icon: 34.08 units from (297, 49).
      expect(wifi.getAttribute('transform')).toBe('translate(297 49) scale(1.42)')
      expect(wifi.getAttribute('stroke')).toBe('var(--on-tint)')
      expect(wifi.getAttribute('stroke-width')).toBe('2')

      const svg = renderPit('offline')
      const icon = group(svg, 'extras')!.querySelector('svg')!
      expect([...icon.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(sourcePaths)
      expect(icon).toHaveAttribute('x', '297')
      expect(icon).toHaveAttribute('y', '49')
      expect(icon).toHaveAttribute('width', '34.08')
      expect(icon).toHaveAttribute('height', '34.08')
      expect(icon).toHaveAttribute('viewBox', '0 0 24 24')
      expect(icon).toHaveAttribute('stroke', 'var(--on-tint)')
      expect(icon).toHaveAttribute('stroke-width', '2')
      expect(icon).toHaveAttribute('fill', 'none')
      expect(icon).toHaveAttribute('aria-hidden', 'true')
      // It sits on the blush circle, drawn before the icon.
      const [circle] = group(svg, 'extras')!.children
      expect(signature(circle!)).toBe('circle fill=var(--tint-blush)')
      expect(circle).toHaveAttribute('cx', '314')
      expect(circle).toHaveAttribute('r', '26')
    })
  })

  describe('wave-card badges', () => {
    it('shows the heart and play badges only with extras and at 200 px or wider', () => {
      const shown = (size: number, extras?: boolean) =>
        render(<Mascot size={size} extras={extras} />).container.querySelector('[data-pit="extras"]') !== null
      expect(shown(200, true)).toBe(true)
      expect(shown(500, true)).toBe(true)
      expect(shown(199, true)).toBe(false)
      expect(shown(150, true)).toBe(false)
      expect(shown(500, false)).toBe(false)
      expect(shown(500)).toBe(false)
    })

    it('the heart is a violet circle with a white heart, the play badge a mint circle with an on-tint triangle', () => {
      const svg = renderPit('wave-card', { extras: true })
      const [heartCircle, heart, playCircle, play] = group(svg, 'extras')!.children
      expect(signature(heartCircle!)).toBe('circle fill=var(--brand)')
      expect(signature(heart!)).toBe(`path fill=${WHITE}`)
      expect(signature(playCircle!)).toBe('circle fill=var(--tint-mint)')
      expect(signature(play!)).toBe('path fill=var(--on-tint)')
    })

    it('the card is a white card with a brand-line outline, a brand-text title bar and three card lines', () => {
      const svg = renderPit('wave-card')
      const card = group(svg, 'card')!
      expect(group(svg, 'arms-front')!.contains(card)).toBe(true)
      expect([...card.children].map(signature)).toEqual([
        `rect fill=${WHITE} stroke=var(--brand-line)`,
        'rect fill=var(--brand-text)',
        `rect fill=${CARD_LINE}`,
        `rect fill=${CARD_LINE}`,
        `rect fill=${CARD_LINE}`,
      ])
    })

    it.each(EXPRESSIONS.filter((e) => e !== 'wave-card'))('%s has no card and no heart or play badge', (expression) => {
      const svg = renderPit(expression, { extras: true })
      expect(group(svg, 'card')).toBeNull()
      expect(paints(svg)).not.toContain('var(--brand)')
      expect(paints(svg)).not.toContain('var(--tint-mint)')
      expect(paints(svg)).not.toContain(CARD_LINE)
    })
  })

  describe('the extras of the other expressions are part of the expression', () => {
    it.each(['rest', 'offline', 'lost', 'thinking'] as const)('%s shows its extra at any size, with or without the extras prop', (expression) => {
      for (const size of [88, 120, 170, 260]) {
        for (const extras of [undefined, false, true]) {
          const svg = renderPit(expression, { size, extras })
          expect(group(svg, 'extras'), `${size} ${String(extras)}`).not.toBeNull()
        }
      }
    })

    it.each(['wave', 'error'] as const)('%s has no extra', (expression) => {
      expect(group(renderPit(expression, { extras: true }), 'extras')).toBeNull()
    })

    it('rest: "z z" in --brand-text, two stroked zigzags and nothing filled', () => {
      const svg = renderPit('rest')
      const zs = [...group(svg, 'extras')!.querySelectorAll('path')]
      expect(zs).toHaveLength(2)
      for (const z of zs) {
        expect(z).toHaveAttribute('stroke', 'var(--brand-text)')
        expect(z).toHaveAttribute('fill', 'none')
      }
    })

    it('lost: the "?" is a --brand-text curve with a --brand-text dot', () => {
      const svg = renderPit('lost')
      const extras = group(svg, 'extras')!
      expect(extras.querySelector('path')).toHaveAttribute('stroke', 'var(--brand-text)')
      expect(extras.querySelector('circle')).toHaveAttribute('fill', 'var(--brand-text)')
    })
  })

  describe('thinking (the chat bubble, UX-spec §7)', () => {
    const at = (el: Element | null, attrs: string[]) => attrs.map((a) => el?.getAttribute(a))

    it('is listed after lost and before walk', () => {
      const list = [...PIT_EXPRESSIONS]
      expect(list.indexOf('thinking')).toBe(list.indexOf('lost') + 1)
      expect(list.indexOf('walk')).toBe(list.indexOf('thinking') + 1)
    })

    it('renders data-expression="thinking" with the shared groups and an extras group', () => {
      const svg = renderPit('thinking', { size: 52 })
      expect(svg).toHaveAttribute('data-expression', 'thinking')
      for (const name of ['shadow', 'feet', 'body', 'antenna', 'head', 'face', 'arms-behind', 'arms-front', 'extras']) {
        expect(group(svg, name), name).not.toBeNull()
      }
    })

    it('the eyes glance up and to the right of the smiling eyes, the right brow is raised, the hand rests on the chin', () => {
      const svg = renderPit('thinking')
      const [leftEye, rightEye] = [...group(svg, 'face')!.querySelectorAll('ellipse')].filter((e) => e.getAttribute('fill') === FEATURE)
      expect(at(leftEye!, ['cx', 'cy', 'rx', 'ry'])).toEqual(['194', '129', '9', '12'])
      expect(at(rightEye!, ['cx', 'cy', 'rx', 'ry'])).toEqual(['244', '129', '9', '12'])
      const brows = group(svg, 'face')!.querySelector('path')!
      expect(brows.getAttribute('d')).toBe('M176 110 L 198 108 M232 102 Q 244 94 258 102')
      expect(brows).toHaveAttribute('stroke-width', '5.5')
      const hand = group(svg, 'arms-front')!.querySelector('circle')!
      expect(at(hand, ['cx', 'cy', 'r'])).toEqual(['201', '221', '12'])
    })

    it('the cloud is a --brand-soft pill with a --brand-line outline, three --brand-text dots and two --brand-line trail dots', () => {
      const svg = renderPit('thinking')
      const extras = group(svg, 'extras')!
      const cloud = extras.querySelector('rect')!
      expect(at(cloud, ['x', 'y', 'width', 'height', 'rx', 'fill', 'stroke', 'stroke-width'])).toEqual([
        '286', '10', '64', '40', '20', 'var(--brand-soft)', 'var(--brand-line)', '3',
      ])
      const dots = [...extras.querySelectorAll('circle')]
      expect(dots.map((d) => at(d, ['cx', 'cy', 'r', 'fill']))).toEqual([
        ['286', '78', '4', 'var(--brand-line)'],
        ['292', '66', '6', 'var(--brand-line)'],
        ['304', '30', '4', 'var(--brand-text)'],
        ['318', '30', '4', 'var(--brand-text)'],
        ['332', '30', '4', 'var(--brand-text)'],
      ])
    })

    it('the cloud and the head fit inside the circle of the head crop, so the round bubble does not cut them off', () => {
      const [x, y, size] = pitViewBox('head').split(' ').map(Number) as [number, number, number]
      const cx = x + size / 2
      const cy = y + size / 2
      // The cloud's far dot (330, 30) with the pill's reach beyond it (21.5), and the head ring (centre 214, 140, outer radius 85).
      expect(Math.hypot(330 - cx, 30 - cy) + 21.5).toBeLessThanOrEqual(size / 2)
      expect(Math.hypot(214 - cx, 140 - cy) + 85).toBeLessThanOrEqual(size / 2)
    })
  })

  describe('crop="head" (the chat bubble, UX-spec §7)', () => {
    it('gives the 112 -28 272 272 viewBox and a square box', () => {
      const { container } = render(<Mascot expression="thinking" size={52} crop="head" />)
      const svg = container.querySelector('svg')!
      expect(svg).toHaveAttribute('viewBox', '112 -28 272 272')
      expect(svg).toHaveAttribute('width', '52')
      expect(svg).toHaveAttribute('height', '52')
      expect(svg).toHaveAttribute('data-expression', 'thinking')
    })

    it('stays aria-hidden, direction ltr and never mirrored, in right-to-left too', () => {
      const { container } = render(
        <div dir="rtl" lang="he">
          <Mascot expression="thinking" size={52} crop="head" />
        </div>,
      )
      const svg = container.querySelector('svg')!
      expect(svg).toHaveAttribute('aria-hidden', 'true')
      expect(svg).toHaveAttribute('direction', 'ltr')
      expect(svg).not.toHaveAttribute('transform')
      expect(svg.getAttribute('class') ?? '').not.toMatch(/rtl:|scale-x/)
    })

    it('applies to any still expression and keeps all its groups', () => {
      const svg = render(<Mascot expression="wave" size={80} crop="head" />).container.querySelector('svg')!
      expect(svg).toHaveAttribute('viewBox', '112 -28 272 272')
      expect(svg).toHaveAttribute('height', '80')
      expect(group(svg, 'head')).not.toBeNull()
    })

    it('without crop the viewBox and the ratio are those of the whole drawing', () => {
      const svg = renderPit('thinking', { size: 360 })
      expect(svg).toHaveAttribute('viewBox', '0 0 360 370')
      expect(svg).toHaveAttribute('height', '370')
    })

    it('is ignored by walk', () => {
      const { container } = render(<LazyMascot expression="walk" size={260} crop="head" />)
      const svg = container.querySelector('svg')!
      expect(svg).toHaveAttribute('viewBox', '0 0 360 370')
      expect(Number(svg.getAttribute('height'))).toBeCloseTo((260 * 370) / 360, 2)
    })

    it('the place holder of the lazy Mascot has the same crop and size', async () => {
      const { container } = render(<LazyMascot expression="thinking" size={52} crop="head" className="probe" />)
      const box = container.querySelector('svg.probe')!
      expect(box).toHaveAttribute('viewBox', '112 -28 272 272')
      expect(box).toHaveAttribute('height', '52')
      await waitFor(() => expect(container.querySelector('svg.probe [data-pit="body"]')).not.toBeNull())
      expect(container.querySelector('svg.probe')).toHaveAttribute('viewBox', '112 -28 272 272')
    })

    it('pitHeight: the square for the crop, the ratio otherwise', () => {
      expect(pitHeight(52, 'head')).toBe(52)
      expect(pitHeight(360)).toBe(370)
    })
  })

  it('every token colour of SIGN-IN.md §5 and MASCOT.md §2 and every fixed colour is used by some expression', () => {
    const used = new Set(EXPRESSIONS.flatMap((e) => paints(renderPit(e, { extras: true }))))
    for (const color of [...TOKEN_COLORS, ...FIXED_COLORS]) expect(used.has(color), color).toBe(true)
  })
})

// MASCOT.md §2 and §5: `walk` is the one animated Pit. Its geometry (feet, arms, shadow) differs a little from the still
// expressions, so it is drawn on its own groups; its motion is plain CSS in mascot-walk.css.
describe('walk (the loading screen Pit)', () => {
  const GEOMETRY = ['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height']
  const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-linecap']

  /** `var(--x, #fallback)` in the source is `var(--x)` in the component: tokens only, no fallback hex. */
  const noFallback = (value: string | null | undefined) => value?.replace(/var\((--[\w-]+),\s*#[0-9A-Fa-f]+\)/, 'var($1)')

  function effective(el: Element, attr: string, root: Element): string | undefined {
    for (let node: Element | null = el; node && node !== root; node = node.parentElement) {
      const value = node.getAttribute(attr)
      if (value !== null) return noFallback(value)
    }
    if (attr === 'fill' && el.tagName.toLowerCase() === 'path' && effective(el, 'stroke', root) !== undefined) return 'none'
    return undefined
  }

  const describeShape = (el: Element, root: Element) => ({
    tag: el.tagName.toLowerCase(),
    geometry: GEOMETRY.map((attr) => el.getAttribute(attr)),
    paint: PAINT.map((attr) => effective(el, attr, root)),
  })

  const renderWalk = (size = 260) => renderPit('walk', { size })
  const sourceRoot = () => new DOMParser().parseFromString(sourceWalk, 'image/svg+xml').documentElement

  it('is decorative, never mirrored and carries no metadata, title or inline style', () => {
    const { container } = render(
      <div dir="rtl" lang="he">
        <Mascot expression="walk" size={260} />
      </div>,
    )
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('data-expression', 'walk')
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('focusable', 'false')
    expect(svg).toHaveAttribute('direction', 'ltr')
    expect(svg).toHaveAttribute('viewBox', '0 0 360 370')
    expect(svg).toHaveAttribute('width', '260')
    expect(svg).not.toHaveAttribute('role')
    expect(svg).not.toHaveAttribute('transform')
    expect(svg.getAttribute('class') ?? '').not.toMatch(/rtl:|scale-x/)
    expect(svg.querySelector('title, metadata, style, animate, animateTransform, animateMotion, set')).toBeNull()
    expect(svg.outerHTML).not.toMatch(/c2pa|scale\(\s*-/)
    expect(svg.querySelectorAll('[style]')).toHaveLength(0)
    expect(svg.querySelectorAll('[transform]')).toHaveLength(0)
  })

  it('draws every shape of pit-walk-themed.svg in the same order with the same geometry and paint', () => {
    const root = sourceRoot()
    expect(root.tagName).toBe('svg')
    const svg = renderWalk()
    expect(shapes(svg).map((el) => describeShape(el, svg))).toEqual(shapes(root).map((el) => describeShape(el, root)))
  })

  it('has the right shape count in each group and a token or fixed colour on each element', () => {
    const svg = renderWalk()
    // 11 dashes 24 by 4, every 48 units from -48, in --brand-line.
    const ground = shapesIn(group(svg, 'ground'))
    expect(ground).toEqual(times(11, 'rect fill=var(--brand-line)'))
    const xs = shapes(group(svg, 'ground')!).map((el) => Number(el.getAttribute('x')))
    expect(xs).toEqual(Array.from({ length: 11 }, (_, i) => -48 + 48 * i))
    expect(signature(group(svg, 'shadow')!)).toBe('ellipse fill=var(--brand-line)')
    expect(shapesIn(group(svg, 'feet'))).toEqual(times(2, 'ellipse fill=var(--ink)'))
    expect(shapesIn(group(svg, 'arms'))).toEqual([...times(2, ARM), ...times(2, HAND)].sort())
    expect(signature(group(svg, 'body')!)).toBe('rect fill=var(--ink)')
    expect(shapesIn(group(svg, 'antenna'))).toEqual(['circle fill=var(--brand-text)', 'path fill=none stroke=var(--ink)'])
    expect(signature(group(svg, 'head')!)).toBe(`circle fill=${WHITE} stroke=var(--ink)`)
    expect(shapesIn(group(svg, 'face'))).toEqual(
      [...times(2, `ellipse fill=${FEATURE}`), ...times(2, `circle fill=${WHITE}`), ...times(2, `ellipse fill=${CHEEK}`), `path fill=none stroke=${FEATURE}`].sort(),
    )
    for (const value of paints(svg).filter((v) => v !== 'none')) {
      expect([...TOKEN_COLORS, ...FIXED_COLORS], value).toContain(value)
    }
    expect(svg.querySelector('[data-pit="extras"]')).toBeNull()
    expect(svg.querySelector('[data-pit="card"]')).toBeNull()
  })

  it('puts the animation classes on the parts the motion table names', () => {
    const svg = renderWalk()
    const cls = (selector: string) => [...svg.querySelectorAll(selector)].length
    expect(svg).toHaveClass('pit-walk')
    expect(cls('[data-pit="ground"].pit-walk-ground')).toBe(1)
    // Each foot steps; the second runs half a cycle later.
    expect(cls('[data-pit="feet"] ellipse.pit-walk-foot')).toBe(2)
    expect(cls('[data-pit="feet"] ellipse.pit-walk-foot-later')).toBe(1)
    expect(cls('.pit-walk-tilt > .pit-walk-bob')).toBe(1)
    expect(cls('.pit-walk-bob .pit-walk-arm-l, .pit-walk-bob .pit-walk-arm-r')).toBe(2)
    expect(cls('.pit-walk-bob .pit-walk-ant')).toBe(1)
    expect(cls('[data-pit="face"] ellipse.pit-walk-eye')).toBe(2)
    // The body, head and face bob and tilt with the group, so they are inside it.
    for (const part of ['body', 'antenna', 'head', 'face', 'arms']) {
      expect(svg.querySelector(`.pit-walk-bob [data-pit="${part}"], .pit-walk-bob[data-pit="${part}"]`), part).not.toBeNull()
    }
    // The ground, the shadow and the feet stay outside the bob (the feet step on their own).
    for (const part of ['ground', 'shadow', 'feet']) expect(svg.querySelector(`.pit-walk-bob [data-pit="${part}"]`), part).toBeNull()
  })

  describe('mascot-walk.css', () => {
    // Whitespace, the last `;` of a rule and a leading zero do not matter.
    const squash = (text: string) => text.replace(/\s+/g, '').replaceAll(';}', '}').replace(/([^\d])0\./g, '$1.')
    const css = squash(walkCss)
    const source = squash(
      sourceRoot().querySelector('style')!.textContent!.replaceAll('pw-', 'pit-walk-'),
    )

    it('carries the eight keyframes of the source unchanged, renamed pit-walk-*', () => {
      const keyframes = (text: string) => [...text.matchAll(/@keyframes[\w-]+\{(?:[^{}]*\{[^{}]*\})+\}/g)].map((m) => m[0])
      const wanted = keyframes(source)
      expect(wanted).toHaveLength(8)
      expect(keyframes(css)).toEqual(wanted)
    })

    it('runs one step pair in 0.8 s and the bob and the antenna every 0.4 s, linear ground, a blink every 3.2 s', () => {
      expect(css).toContain('.pit-walk-foot{animation:pit-walk-step.8sease-in-outinfinite}')
      expect(css).toContain('.pit-walk-foot-later{animation-delay:-.4s}')
      expect(css).toContain('.pit-walk-bob{animation:pit-walk-bob.4sease-in-outinfinite}')
      expect(css).toContain('animation:pit-walk-tilt.8sease-in-outinfinite')
      expect(css).toContain('animation:pit-walk-swing-l.8sease-in-outinfinite')
      expect(css).toContain('animation:pit-walk-swing-r.8sease-in-outinfinite')
      expect(css).toContain('animation:pit-walk-wobble.4sease-in-outinfinite')
      expect(css).toContain('.pit-walk-ground{animation:pit-walk-ground.8slinearinfinite}')
      expect(css).toContain('animation:pit-walk-blink3.2sinfinite')
      // The origins of the source, in drawing units.
      expect(css).toContain('transform-origin:136px336px')
      expect(css).toContain('transform-origin:104px236px')
      expect(css).toContain('transform-origin:168px246px')
      expect(css).toContain('transform-origin:214px58px')
    })

    it('uses no colour at all: the drawing carries its tokens in its attributes', () => {
      expect(walkCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|var\(--/)
    })

    it('reduced motion: every animation stops, Pit stands still', () => {
      const block = /@media\(prefers-reduced-motion:reduce\)\{(.*)\}$/.exec(css)?.[1]
      expect(block).toBeDefined()
      expect(block).toContain('.pit-walk*')
      expect(block).toContain('animation:none!important')
      // Every animated rule is outside that block and is covered by the catch-all above.
      const rules = css.replace(/@keyframes[\w-]+\{(?:[^{}]*\{[^{}]*\})+\}/g, '').replace(/@media.*$/, '')
      expect(rules.match(/animation:/g)!.length).toBe(8)
    })
  })

  it('no still expression is animated or carries a walk class', () => {
    for (const expression of EXPRESSIONS) {
      const svg = renderPit(expression, { extras: true })
      expect(svg.outerHTML, expression).not.toMatch(/pit-walk/)
    }
  })
})

describe('Mascot loads the still expressions on first use (SPEC §10.2)', () => {
  it('holds the place with an empty box of the same size, then draws Pit', async () => {
    const { container } = render(<LazyMascot expression="rest" size={170} className="probe" />)
    const box = container.querySelector('svg.probe')!
    expect(box.getAttribute('data-expression')).toBe('rest')
    expect(box.getAttribute('aria-hidden')).toBe('true')
    expect(box.getAttribute('width')).toBe('170')
    await waitFor(() => expect(container.querySelector('svg.probe [data-pit="body"]')).not.toBeNull())
    expect(container.querySelectorAll('svg')).toHaveLength(1)
    expect(container.querySelector('svg.probe')!.getAttribute('height')).toBe(box.getAttribute('height'))
    expect(screen.queryByRole('img')).toBeNull()
  })
  it('draws the walking Pit at once', () => {
    const { container } = render(<LazyMascot expression="walk" size={260} />)
    expect(container.querySelector('[data-pit="body"]')).not.toBeNull()
  })
})
