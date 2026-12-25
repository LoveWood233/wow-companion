import process, { argv, stdin } from 'node:process'

import { text } from 'node:stream/consumers'

import { LogLevelString, useLogg } from '@guiiai/logg'
import { cac } from 'cac'

import { name, version } from '../package.json'
import { forwardHook } from './hook'

const cli = cac('wow-companion-plugin-claude-code-cli')
const logger = useLogg(name)
cli.help().version(version)

cli
  .command('send', 'Read a Claude Code hook from stdin and forward user prompts')
  .option('--debug', 'Show debug logs')
  .option('-l, --logLevel <level>', 'Set log level: debug, info, warn, error, silent')
  .option('--quiet', 'Suppress all logs')
  .action(async () => {
    if (stdin.isTTY) {
      throw new Error('Pipe a Claude Code hook to send on stdin.')
    }
    if (!cli.options.quiet && cli.options.logLevel !== 'silent' && (cli.options.debug || cli.options.logLevel === 'debug')) {
      logger.withLogLevelString(LogLevelString.Debug).debug('Reading hook from stdin')
    }
    await forwardHook(await text(stdin))
  })

/**
 * Read one hook from stdin. Report a failed delivery to the calling process.
 *
 * Call stack:
 *
 * runCLI (./run)
 *   -> send
 *     -> {@link forwardHook}
 */
export async function runCLI(): Promise<void> {
  try {
    cli.parse(argv, { run: false })
    if (!cli.matchedCommand) {
      if (cli.options.help || cli.options.version)
        return
      if (argv.length > 2)
        throw new Error('Unknown command. Run --help for available commands.')
      cli.outputHelp()
      return
    }

    await cli.runMatchedCommand()
  }
  catch (error) {
    if (!cli.options.quiet && cli.options.logLevel !== 'silent') {
      logger.error(String(error))
    }
    process.exitCode = 1
  }
}
