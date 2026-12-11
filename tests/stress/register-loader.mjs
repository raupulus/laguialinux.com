import { register } from 'node:module'

register('./client-loader.mjs', import.meta.url)
