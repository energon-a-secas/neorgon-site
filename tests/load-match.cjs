// The hub's scripts are plain <script> files; package.json may call .js a module.
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const module_ = { exports: {} }
new Function('module', 'window', readFileSync(join(__dirname, '../js/search-match.js'), 'utf8'))(module_, undefined)
module.exports = module_.exports
