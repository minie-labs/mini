// the sharing bar's page: shows the line, says how big it is so its view can be fitted, and passes Stop and × on
const { ipcRenderer } = require('electron')
const bar = document.getElementById('bar')
const text = document.getElementById('text')
const stop = document.getElementById('stop')
const close = document.getElementById('close')

ipcRenderer.on('shareBarShow', function (e, data) {
  document.documentElement.classList.toggle('light', !data.dark)
  // the site in bold: "%s is sharing your screen", with the site where %s was
  text.textContent = ''
  const at = data.text.indexOf(data.site)
  if (data.site && at >= 0) {
    text.append(data.text.slice(0, at))
    const b = document.createElement('b')
    b.textContent = data.site
    text.append(b, data.text.slice(at + data.site.length))
  } else {
    text.textContent = data.text
  }
  stop.textContent = data.stop
  close.title = data.close
  close.setAttribute('aria-label', data.close)
  const box = document.body.getBoundingClientRect()
  ipcRenderer.send('shareBarSize', { width: box.width, height: box.height })
  requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.add('shown')))
})
ipcRenderer.on('shareBarHide', function () {
  bar.classList.remove('shown')
})
stop.addEventListener('click', () => ipcRenderer.send('shareBarStop'))
close.addEventListener('click', () => ipcRenderer.send('shareBarClose'))
