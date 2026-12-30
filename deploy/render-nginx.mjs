import { pathToFileURL } from 'node:url';

// Candidate config only: write to a review file, never overwrite a live config.
export function renderNginx(host) {
  if (typeof host !== 'string' || host.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host)) {
    throw new Error('Expected a lowercase DNS hostname, without scheme, port or path');
  }
  return `# Generated candidate; include inside nginx http{}. Requires valid TLS files.
map "$request_method:$request_uri" $relief_allowed {
    default 0;
    ~^GET:/donate(?:\\?.*)?$ 1;
    ~^GET:/_next/static/[a-zA-Z0-9_./-]+(?:\\?.*)?$ 1;
    "~^GET:/api/fiat/(?:config|campaigns|summary(?:\\?campaignId=(?:relief-demo|[a-f0-9-]{36}))?)$" 1;
    ~^POST:/api/fiat/donations$ 1;
    "~^GET:/api/fiat/donations/[a-f0-9]{64}$" 1;
    ~^POST:/api/webhooks/sepay$ 1;
}
# Reject ambiguous raw paths BEFORE nginx normalizes them; queries may be encoded.
map $request_uri $relief_bad_path {
    default 0;
    ~^[^?]*% 1;
    ~^[^?]*// 1;
    ~^[^?]*/\\. 1;
}
limit_req_zone $binary_remote_addr zone=relief_requests:1m rate=10r/s;
limit_conn_zone $binary_remote_addr zone=relief_connections:1m;
server {
    listen 443 ssl default_server;
    server_name _;
    ssl_reject_handshake on;
    access_log off;
    error_log /dev/null;
    return 404;
}
server {
    listen 443 ssl;
    server_name ${host};
    ssl_certificate /etc/letsencrypt/live/${host}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${host}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    if ($http_host != "${host}") { return 403; }
    if ($relief_bad_path) { return 404; }
    if ($relief_allowed = 0) { return 404; }
    # No URLs/query tokens or bank payloads in nginx logs. Use aggregate monitoring.
    access_log off;
    error_log /dev/null;
    server_tokens off;
    client_max_body_size 16k;
    client_header_timeout 10s;
    client_body_timeout 10s;
    send_timeout 15s;
    keepalive_timeout 15s;
    limit_req zone=relief_requests burst=40 nodelay;
    limit_req_status 429;
    limit_conn relief_connections 20;
    limit_conn_status 429;
    add_header Referrer-Policy no-referrer always;
    add_header X-Content-Type-Options nosniff always;
    add_header Cache-Control no-store always;
    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header Connection "";
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header Forwarded "";
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header Authorization "";
        proxy_set_header Cookie "";
        proxy_set_header X-Middleware-Subrequest "";
        proxy_connect_timeout 3s;
        proxy_read_timeout 15s;
        proxy_send_timeout 15s;
        proxy_hide_header Cache-Control;
        proxy_hide_header X-Powered-By;
        proxy_hide_header Set-Cookie;
        proxy_no_cache 1;
        proxy_cache off;
    }
}
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(renderNginx(process.argv[2]));
}
