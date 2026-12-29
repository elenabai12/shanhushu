// The page about this site, opened by either ⓘ.
{
  const info = document.getElementById('info');
  for (const id of ['about', 'credit']) document.getElementById(id).addEventListener('click', () => { info.showModal(); info.focus(); });
  info.addEventListener('click', e => { if (e.target === info || e.target.closest('.shut')) info.close(); });
}
