# Pretend cloud storage on another address, for pdfimg.spec.js (a real server, so the browser applies its real permission rules).
# /storage/v1/object/public/...        -> the picture WITHOUT the permission header (what broke the preview and the PDF)
# /storage/v1/object/authenticated/... -> the picture WITH the header, only when a login token comes with it
import http.server, os, sys
FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fixtures')
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def cors(self):
        self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Access-Control-Allow-Headers', 'apikey, authorization')
    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.end_headers()
    def do_GET(self):
        name = os.path.basename(self.path.split('?')[0]); f = os.path.join(FIX, name); auth = '/authenticated/' in self.path
        if not os.path.isfile(f) or (auth and not self.headers.get('Authorization')):
            self.send_response(404); self.cors(); self.end_headers(); return
        self.send_response(200); self.send_header('Content-Type', 'image/jpeg'); self.send_header('Cache-Control', 'max-age=3600')
        if auth: self.cors()
        self.end_headers(); self.wfile.write(open(f, 'rb').read())
http.server.ThreadingHTTPServer(('localhost', int(sys.argv[1]) if len(sys.argv) > 1 else 8091), H).serve_forever()
