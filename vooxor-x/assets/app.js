const form = document.querySelector('form');
const msg = document.querySelector('#msg');
const btn = form.querySelector('button');
const ar = document.documentElement.lang === 'ar';
form.addEventListener('submit',async event=>{
  event.preventDefault();
  btn.disabled = true;
  msg.textContent = ar?'جارٍ تجهيز الفيديو…':'Preparing your video…';
  try {
    const response = await fetch(form.action+'?'+new URLSearchParams(new FormData(form)));
    if(!response.ok) throw Error(await response.text());
    const blob = await response.blob();
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || 'vooxor-x.mp4';
    link.textContent = ar?'حفظ الفيديو':'Save video';
    msg.replaceChildren(link);
    link.click();
    window.dispatchEvent(new Event('vooxor-video-ready'));
    setTimeout(()=>URL.revokeObjectURL(href),300000);
  } catch(e) { msg.textContent = e.message; }
  finally { btn.disabled = false; }
});
