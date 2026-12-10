// Apariencia antes del primer render (evita el destello blanco). Misma regla que resolverTema() en src/lib/tema-apariencia.ts.
(function () {
  try {
    var p = localStorage.getItem('pronoia.apariencia');
    var oscuro = p === 'oscuro' || (p === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (!oscuro) return;
    document.documentElement.setAttribute('data-theme', 'dark');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', '#12151A');
  } catch (e) { /* localStorage bloqueado: queda en claro */ }
})();
