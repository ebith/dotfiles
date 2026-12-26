#!/usr/bin/env node
//MISE description="Write an English commit message from the staged or unstaged git diff"
//MISE dir="{{cwd}}"

const { spawnSync } = require('node:child_process')
const { accessSync, constants, existsSync, statSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const PROMPT = 'Write an English commit message for the git diff below. Output only the commit message, with no code fence or explanation. Use a concise imperative subject line. Whenever possible, keep the message to a single line; add a body only when the subject alone cannot convey why. Do not run tools; the diff is complete.'
const DSH_ARGS = ['headless', '--permission-mode', 'read-only', '--approval-policy', 'never']

function isExecutable(file) {
  try {
    if (!statSync(file).isFile()) return false
    if (process.platform !== 'win32') accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function findCommand(name) {
  const extensions = process.platform === 'win32'
    ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : ['']
  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    if (directory === '') continue
    for (const extension of extensions) {
      const candidate = path.join(directory, name + extension)
      if (isExecutable(candidate)) return candidate
    }
  }
  return undefined
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.trim() || `git ${args.join(' ')} failed`)
  return result.stdout
}

function windowsShell(commandLine, options) {
  return spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', commandLine], options)
}

function ghqRoot() {
  const result = process.platform === 'win32'
    ? windowsShell('ghq root', { encoding: 'utf8' })
    : spawnSync('ghq', ['root'], { encoding: 'utf8' })
  const root = result.status === 0 ? result.stdout.trim() : ''
  return root === '' ? path.join(os.homedir(), 'ghq') : root
}

function runDsh(input) {
  const options = {
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  }
  const dsh = findCommand('dsh')
  if (dsh !== undefined) {
    return process.platform === 'win32'
      ? windowsShell(`dsh ${DSH_ARGS.join(' ')}`, options)
      : spawnSync(dsh, DSH_ARGS, options)
  }

  const cli = path.join(
    ghqRoot(),
    'github.com', 'shiguredo', 'deepseek-harness',
    'apps', 'cli', 'lib', 'bin.js',
  )
  if (!existsSync(cli)) {
    throw new Error(`dsh command not found on PATH and DSH checkout not found at ${cli}`)
  }
  return spawnSync(process.execPath, [cli, ...DSH_ARGS], options)
}

function main() {
  let diff
  try {
    diff = git(['diff', '--no-color', '--staged'])
    if (diff.trim() === '') diff = git(['diff', '--no-color'])
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }
  if (diff.trim() === '') {
    console.error('No changes to summarize.')
    return 1
  }

  let result
  try {
    result = runDsh(`${PROMPT}\n\n${diff}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }
  if (result.error) {
    console.error(result.error.message)
    return 1
  }
  if (result.status !== 0) {
    if (result.stderr) process.stderr.write(result.stderr)
    return result.status ?? 1
  }
  process.stdout.write(`\n${result.stdout ?? ''}`)
  return 0
}

process.exitCode = main()
