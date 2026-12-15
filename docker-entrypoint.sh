#!/bin/sh
set -e

git config --global --add safe.directory '*'
git config --global init.defaultBranch main

exec node server.js
