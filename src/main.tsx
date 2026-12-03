import './index.css'
import { bootstrap } from './bootstrap.tsx'

bootstrap(document.getElementById('root')!).catch((e: unknown) => console.error('bootstrap failed', e))
