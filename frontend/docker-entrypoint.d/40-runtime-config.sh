#!/bin/sh
set -eu

# Everything in this file is public to the browser. Never write a secret here.
escape_js_single_quote() {
  printf '%s' "$1" | sed "s/'/'\\\\''/g"
}

api_base_url=$(escape_js_single_quote "${API_BASE_URL:-/api/v1}")

cat > /usr/share/nginx/html/runtime-config.js <<EOF
window.__MY_LEDGE_RUNTIME_CONFIG__ = {
  apiBaseUrl: '${api_base_url}'
};
EOF
