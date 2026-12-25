#!/bin/sh
# Pylon's own git (scripts/get-git.sh puts this in it as cmd/git).
R=${0%/*}/..
GIT_EXEC_PATH=$R/libexec/git-core GIT_TEMPLATE_DIR=$R/share/git-core/templates GIT_CONFIG_SYSTEM=$R/etc/gitconfig
export GIT_EXEC_PATH GIT_TEMPLATE_DIR GIT_CONFIG_SYSTEM
exec "$R/libexec/git-core/git" "$@"
