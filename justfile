default:
    @just --list

build:
    node scripts/build.mjs

test:
    node --test tests/*.test.mjs web/knowledge/*.test.mjs web/offline/*.test.mjs web/today/*.test.mjs web/today/*/*.test.mjs

ci: test build
    node scripts/check-readme.mjs
    node scripts/check-contrast.mjs
    sh scripts/check-today-browser.sh

demo: build
    @node scripts/demo.mjs

book:
    mdbook build docs/book

# Verify the standalone installer using private release fixtures.
installer-check:
    sh -n install.sh
    python3 scripts/test-install-release.py

# Repository-wide validation entrypoint.
check: ci
