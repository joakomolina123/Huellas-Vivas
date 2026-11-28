// Punto de entrada: conecta las DOS bases de datos y recién entonces abre el puerto.
const { puerto } = require('./configuracion/variables');
const { conectarBD } = require('./configuracion/baseDeDatos');
const { verificarConexion } = require('./configuracion/mysql');
const app = require('./aplicacion');

async function iniciar() {
  await Promise.all([conectarBD(), verificarConexion()]); // MongoDB Atlas + MySQL (TiDB Cloud)
  app.listen(puerto, () => console.log(`API Huellas Vivas escuchando en el puerto ${puerto}`));
}

iniciar().catch((error) => {
  console.error('No se pudo iniciar el servidor:', error.message);
  process.exit(1);
});
