# Pretend cloud storage on another address, for pdfimg.spec.js.
# /storage/v1/object/public/...        -> the picture, but WITHOUT the permission header (what breaks the PDF)
# /storage/v1/object/authenticated/... -> the picture WITH the header, only when signed in
import http.server, os, sys
FIX = os.path.join(os.path.dirname(__file__), '..', 'fixtures')
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'apikey, authorization')
    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.end_headers()
    def do_GET(self):
        name = os.path.basename(self.path.split('?')[0]); f = os.path.join(FIX, name)
        auth = '/authenticated/' in self.path
        if not os.path.isfile(f) or (auth and not self.headers.get('Authorization')):
            self.send_response(404); self.cors(); self.end_headers(); return
        self.send_response(200); self.send_header('Content-Type', 'image/png' if name.endswith('png') else 'image/jpeg')
        if auth: self.cors()
        self.end_headers(); self.wfile.write(open(f, 'rb').read())
http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8091), H).serve_forever()
