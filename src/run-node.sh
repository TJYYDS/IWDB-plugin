#!/bin/sh
# Unified cross-environment Node >= 22.5 launcher for IWDB Hooks & MCP Server.
# Supports both:
#   /bin/sh ./src/run-node.sh --hook ./src/hooks/pre-invocation.mjs
#   /bin/sh "${PLUGIN_ROOT}/src/run-node.sh" "${PLUGIN_ROOT}/src/mcp/server.mjs"
set -eu

HOOK_MODE=0
if [ "${1:-}" = "--hook" ]; then
  HOOK_MODE=1
  shift
fi

pick_node() {
  for c in \
    "${IWDB_NODE_PATH:-}" \
    "${ANTIGRAVITY_NODE_PATH:-}" \
    "${HOME:+$HOME/.local/bin/node}" \
    "$(command -v node 2>/dev/null || true)" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "/usr/bin/node" \
    "${HOME:+$HOME/.volta/bin/node}" \
    "${HOME:+$HOME/.local/share/fnm/aliases/default/bin/node}" \
    "${HOME:+$HOME/.nvm/current/bin/node}" \
    "${HOME:+$HOME/Library/Application Support/Antigravity/bin/agy-node}"; do
    if [ -n "$c" ] && [ -x "$c" ]; then
      if "$c" -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>22||(a===22&&b>=5)?0:1)" 2>/dev/null; then
        printf '%s\n' "$c"
        return 0
      fi
    fi
  done

  # Fallback: scan nvm versions if ~/.nvm/current symlink is absent
  if [ -n "${HOME:-}" ] && [ -d "$HOME/.nvm/versions/node" ]; then
    for c in $(ls -dr "$HOME/.nvm/versions/node"/v*/bin/node 2>/dev/null || true); do
      if [ -x "$c" ]; then
        if "$c" -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>22||(a===22&&b>=5)?0:1)" 2>/dev/null; then
          printf '%s\n' "$c"
          return 0
        fi
      fi
    done
  fi
  return 1
}

NODE_BIN="$(pick_node || true)"
if [ -z "$NODE_BIN" ]; then
  if [ "$HOOK_MODE" -eq 1 ]; then
    printf '{}'
    exit 0
  fi
  echo "IWDB requires Node.js >= 22.5 (for built-in node:sqlite). Install Node 22+ or set IWDB_NODE_PATH." >&2
  exit 127
fi

exec "$NODE_BIN" "$@"
