// Starts the "who is signed in?" request as soon as the page's HTML arrives, while the scripts are still downloading, instead of
// after they have run. Only inside the app (/app/...). AuthProvider picks the answer up; if it was not usable it asks again the normal way
// (which also renews an expired session).
export const EARLY_ME_SCRIPT = `(function(){try{if(location.pathname.indexOf("/app")===0){window.__eds_me=fetch("/auth/me",{credentials:"same-origin",headers:{Accept:"application/json"}}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}}catch(e){}})()`;
