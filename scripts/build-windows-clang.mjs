#!/usr/bin/env node
// ARM64 Windows 交叉编译（ring 使用 clang GNU 驱动，把 cargo-xwin 的 /imsvc 换成 -isystem）
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2).map((arg) => (arg === '/imsvc' ? '-isystem' : arg))
const compiled = spawnSync('clang', args, { stdio: 'inherit' })
if (compiled.error) throw compiled.error
process.exit(compiled.status ?? 1)
