// 檢查網站圖示檔存在、尺寸正確，且宣告檔路徑指到這些圖。
// 執行：node scripts/check-site-icons.mjs
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = (path) => readFileSync(join(ROOT, path))
const readText = (path) => readFileSync(join(ROOT, path), 'utf8')

function check(name, fn) {
  fn()
  console.log(`PASS ${name}`)
}

function pngInfo(buf) {
  assert.equal(buf.toString('ascii', 1, 4), 'PNG', '不是 PNG')
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR', '缺少 IHDR')
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25],
  }
}

function icoSizes(buf) {
  assert.equal(buf.readUInt16LE(0), 0, 'ICO reserved')
  assert.equal(buf.readUInt16LE(2), 1, '應為 ICO 類型')
  const count = buf.readUInt16LE(4)
  assert.ok(count >= 1, 'ICO 至少要有一個尺寸')
  const sizes = []
  for (let i = 0; i < count; i++) {
    const offset = 6 + i * 16
    const width = buf[offset] || 256
    const height = buf[offset + 1] || 256
    sizes.push(`${width}x${height}`)
  }
  return sizes
}

check('public 與 App Router 圖示檔都在，且尺寸正確', () => {
  const files = {
    'public/icon-192.png': { width: 192, height: 192 },
    'public/icon-512.png': { width: 512, height: 512 },
    'src/app/icon.png': { width: 192, height: 192 },
    'src/app/apple-icon.png': { width: 180, height: 180 },
  }
  for (const [path, expected] of Object.entries(files)) {
    assert.ok(existsSync(join(ROOT, path)), `缺少 ${path}`)
    const info = pngInfo(read(path))
    assert.equal(info.width, expected.width, `${path} 寬度`)
    assert.equal(info.height, expected.height, `${path} 高度`)
    assert.equal(info.colorType, 2, `${path} 應為不透明 RGB（color type 2），避免 iOS 把透明處填成黑色`)
  }
  const icoPath = 'public/favicon.ico'
  assert.ok(existsSync(join(ROOT, icoPath)), '缺少 favicon.ico')
  const sizes = icoSizes(read(icoPath))
  for (const needed of ['16x16', '32x32', '48x48']) {
    assert.ok(sizes.includes(needed), `favicon.ico 應含 ${needed}，實際：${sizes.join(', ')}`)
  }
})

check('manifest.json 指到實際存在的 192／512 圖示', () => {
  const manifest = JSON.parse(readText('public/manifest.json'))
  const srcs = manifest.icons.map((icon) => icon.src)
  assert.deepEqual(srcs, ['/icon-192.png', '/icon-512.png'])
  assert.equal(manifest.icons[0].sizes, '192x192')
  assert.equal(manifest.icons[1].sizes, '512x512')
  const layout = readText('src/app/layout.tsx')
  assert.match(layout, /manifest: '\/manifest\.json'/)
})

console.log('OK 網站圖示檢查全部通過')
