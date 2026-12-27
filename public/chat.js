// Old links (chat.html?ndr=ID) now open the chat screen.
const ndr = new URLSearchParams(location.search).get('ndr');
location.replace('./#/chat' + (ndr ? '/' + encodeURIComponent(ndr) : ''));
