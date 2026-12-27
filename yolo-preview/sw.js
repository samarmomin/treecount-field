const CACHE='treecount-yolo-preview-v01';
const SHELL=['./','./index.html','./style.css','./vision.js','./yolo.js','./app.js','./manifest.webmanifest','./icon.svg','./ort.wasm.min.js','./ort-wasm-simd-threaded.mjs','./ort-wasm-simd-threaded.wasm'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&k.startsWith('treecount-yolo-preview-')).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return;}e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));});

