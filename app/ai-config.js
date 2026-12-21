/* Robotik AI server address for every Robotik app on this site (workshop, Partner Garage, Garage Manager, Fleet Manager, AC Gauge Doctor).
   Empty = each office computer uses its own Ollama (http://localhost:11434).
   When the Robotik VPS is ready: put its https address here (e.g. 'https://ai.example.com') AND add the same address
   to connect-src in the Content-Security-Policy of index.html, partner/, garage/, fleet/ and fleet-global/. See deploy/ai-server/README.md. */
window.RAI_SERVER = 'https://ai.robotikfix.com';
