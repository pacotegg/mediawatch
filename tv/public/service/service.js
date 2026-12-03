/*
 * Servicio de fondo de MediaWatch para las filas del menú de la tele (Smart Hub Preview, «personal preview»).
 * Lo lanza la app (vista-previa.ts) con el JSON ya hecho en el dato «preview»; aquí solo se entrega a la tele y se sale.
 * Samsung lo relanza solo cada 10 minutos; si llega sin datos, no hace nada (la app vuelve a mandarlos al abrirse).
 * Los console.log se ven con `sdb dlog`.
 */
module.exports.onStart = function () {
  console.log('[MW servicio] onStart');
};

module.exports.onRequest = function () {
  console.log('[MW servicio] onRequest');
  var app = tizen.application.getCurrentApplication();
  var json = null;
  try {
    var pedido = app.getRequestedAppControl();
    var datos = (pedido && pedido.appControl && pedido.appControl.data) || [];
    for (var i = 0; i < datos.length; i++) {
      if (datos[i].key === 'preview') json = datos[i].value[0];
    }
  } catch (e) {
    console.log('[MW servicio] sin AppControl: ' + e.message);
  }
  if (!json) {
    console.log('[MW servicio] sin datos, salgo');
    app.exit();
    return;
  }
  try {
    webapis.preview.setPreviewData(json,
      function () { console.log('[MW servicio] setPreviewData OK'); app.exit(); },
      function (e) { console.log('[MW servicio] setPreviewData FALLA: ' + e.message); app.exit(); });
  } catch (e) {
    console.log('[MW servicio] setPreviewData lanza: ' + e.message);
    app.exit();
  }
};

module.exports.onExit = function () {
  console.log('[MW servicio] onExit');
};
