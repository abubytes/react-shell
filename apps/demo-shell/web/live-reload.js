// Reloads the page when the server rebuilds, and shows build errors over it.
const overlay = document.createElement('pre');
overlay.style.cssText =
  'position:fixed;inset:0;z-index:9999;margin:0;padding:32px;overflow:auto;background:rgb(24 8 14/.96);color:#fecdd3;font:14px/1.6 ui-monospace,monospace;white-space:pre-wrap';

let build = null;
new EventSource('/events').onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.error) {
    overlay.textContent = `Build failed\n\n${message.error}`;
    document.body.append(overlay);
  } else if (build !== null && build !== message.build) {
    location.reload();
  } else {
    overlay.remove();
  }
  build = message.build;
};
