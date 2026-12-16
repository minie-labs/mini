// where the copy of the tabs that couldn't be read was kept (js/sessionRestore.js), the path in bold
var backupLoc = new URLSearchParams(window.location.search).get('backupLoc') || ''
var parts = l('sessionRestoreErrorBackupInfo').split('%l')
var path = document.createElement('strong')
path.textContent = backupLoc
document.getElementById('backup-info').replaceChildren(document.createTextNode(parts[0]), path, document.createTextNode(parts[1] || ''))
