#!/usr/bin/env node

/* oxlint-disable no-console -- the CLI writes results to stdout and messages to stderr */

import { parseArgs } from "node:util";

import { UsageError } from "../lib/errors.mjs";

const USAGE = `Usage: patent-splitter [options]

Split bulk patent files into individual documents. Splitting isn't implemented yet.

Options:
  -h, --help  Show this help`;

/**
 * @param {unknown} err
 * @returns {boolean}
 */
const isParseArgsError = (err) =>
  err instanceof TypeError && "code" in err && String(err.code).startsWith("ERR_PARSE_ARGS_");

/**
 * @param {{ argv: string[] }} opts
 * @returns {Promise<number>} exit code
 */
const main = async ({ argv }) => {
  try {
    const { values } = parseArgs({
      args: argv,
      options: { help: { type: "boolean", short: "h" } },
      strict: true,
    });
    if (values.help) {
      console.log(USAGE);
      return 0;
    }

    console.error(USAGE);
    return 1;
  } catch (err) {
    return printError({ err });
  }
};

/**
 * Print an error as one stderr line.
 *
 * @param {{ err: unknown }} opts
 * @returns {number} the exit code
 */
const printError = ({ err }) => {
  const usage = err instanceof UsageError || isParseArgsError(err);
  const message = (err instanceof Error ? err.message : String(err)).split("\n")[0];
  console.error(`patent-splitter: ${usage ? "" : "unexpected error: "}${message}`);

  return 1;
};

if (import.meta.main) {
  main({ argv: process.argv.slice(2) })
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      // main prints its own errors; this catches only a failure while printing one.
      process.exitCode = printError({ err });
    });
}
