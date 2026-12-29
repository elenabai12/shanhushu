// The page about this site, opened by either ⓘ.
{
  const info = document.getElementById('info');
  for (const id of ['about', 'credit']) document.getElementById(id).addEventListener('click', () => { info.showModal(); info.focus(); });
  // The diary can be saved as one file, and a saved file put back here or in another browser.
  const said = document.getElementById('packed'), pick = document.getElementById('backup');
  document.getElementById('pack').addEventListener('click', async () => {
    try {
      const file = await diary.pack(), n = diary.pages.length;
      if (!n) { said.textContent = '日记还是空的'; return; }
      const a = document.createElement('a'), d = new Date();
      a.href = URL.createObjectURL(file); a.download = `珊瑚树日记 ${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}.json`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      said.textContent = `存好了，${n} 株`;
    } catch { said.textContent = '没存成，再试一次'; }
  });
  document.getElementById('unpack').addEventListener('click', () => pick.click());
  pick.addEventListener('change', async () => {
    const file = pick.files[0]; pick.value = '';
    if (!file) return;
    try { const n = await diary.unpack(file); said.textContent = n ? `放回了 ${n} 株` : '这些都已经在了'; } catch { said.textContent = '这个文件放不回来'; }
  });
  info.addEventListener('click', e => { if (e.target === info || e.target.closest('.shut')) info.close(); });
}
