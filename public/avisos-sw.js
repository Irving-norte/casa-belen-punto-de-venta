// Se suma al service worker de la app (importScripts en vite.config.ts).
// Al tocar la notificación de un apartado se abre la app en ese apartado.
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  const ruta = (evento.notification.data && evento.notification.data.ruta) || '#/apartados'
  const destino = new URL(ruta, self.registration.scope).href
  evento.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const abierta = ventanas.find((v) => v.url.startsWith(self.registration.scope))
      if (abierta) {
        await abierta.focus()
        try {
          await abierta.navigate(destino)
        } catch {
          // Si no se puede navegar, basta con traer la app al frente.
        }
        return
      }
      await self.clients.openWindow(destino)
    })(),
  )
})
