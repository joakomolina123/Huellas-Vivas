const { Router } = require('express');
const autenticar = require('../seguridad/verificarSesion');
const { validarIdNumerico } = require('../seguridad/validarId');
const controlador = require('../controladores/notificaciones');

const router = Router();
router.param('id', validarIdNumerico);

// Cada persona ve y maneja solo sus propias notificaciones
router.use(autenticar);

router.get('/', controlador.listar);
router.get('/no-leidas', controlador.contarNoLeidas);
router.patch('/leidas', controlador.marcarTodasLeidas);
router.patch('/:id/leida', controlador.marcarLeida);
router.delete('/:id', controlador.eliminar);

module.exports = router;
