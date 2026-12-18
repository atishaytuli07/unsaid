// Sets light or dark before the page paints, so there's no flash.
{
  const r = document.documentElement, m = matchMedia("(prefers-color-scheme: dark)");
  try { const t = localStorage.getItem("unsaid.theme"); if (t === "light" || t === "dark") r.dataset.theme = t; } catch(e) {}
  const paint = () => r.classList.toggle("dk", r.dataset.theme ? r.dataset.theme === "dark" : m.matches);
  paint();
  m.addEventListener("change", paint);
  new MutationObserver(paint).observe(r, {attributes:true, attributeFilter:["data-theme"]});
}
