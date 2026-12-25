#!/usr/bin/env bash
# Builds the documentation site from a separate checkout with the `/docs/` base,
# then copies the output to the given directory.
#
# Usage: scripts/build-wow-companion-docs.sh <out-dir>
#
# Environment variables:
# - WOW_COMPANION_DOCS_DIR: existing checkout to build, cloned when missing (default: wow-companion-docs)
# - WOW_COMPANION_DOCS_REF: branch or tag to clone (default: main)
# - WOW_COMPANION_VERSION: version shown in the docs navbar (default: version in package.json)
#
# NOTICE: the page changelogs are generated from Git history. The clone here is
# shallow, so a full history checkout must be passed in through WOW_COMPANION_DOCS_DIR
# when the changelogs matter, as the production deploy workflow does.
set -euo pipefail

out_dir="${1:?usage: scripts/build-wow-companion-docs.sh <out-dir>}"
docs_dir="${WOW_COMPANION_DOCS_DIR:-wow-companion-docs}"

if [ ! -d "$docs_dir/.git" ]; then
  git clone --depth 1 --branch "${WOW_COMPANION_DOCS_REF:-main}" "${WOW_COMPANION_DOCS_REPOSITORY:?Set WOW_COMPANION_DOCS_REPOSITORY to the documentation repository URL}" "$docs_dir"
fi

WOW_COMPANION_VERSION="${WOW_COMPANION_VERSION:-$(node -p "require('./package.json').version")}"
export WOW_COMPANION_VERSION

pnpm -C "$docs_dir" install --frozen-lockfile
pnpm -C "$docs_dir" run build:base

rm -rf "$out_dir"
mkdir -p "$(dirname "$out_dir")"
cp -R "$docs_dir/.vitepress/dist" "$out_dir"
