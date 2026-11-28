const { Router } = require('express');
const autenticar = require('../seguridad/verificarSesion');
const autorizar = require('../seguridad/verificarRol');
const { validarObjectId } = require('../seguridad/validarId');
const controlador = require('../controladores/mascotas');

const router = Router();
router.param('id', validarObjectId);

const soloAdmin = [autenticar, autorizar('Administrador')];

// Públicas: cualquiera puede ver el catálogo (RF02, RF03)
router.get('/', controlador.listarCatalogo);
router.get('/ciudades', controlador.listarCiudades);

// Solo Administrador (RF05). Las rutas fijas van antes de "/:id" para no confundirse con un id.
router.get('/gestion', ...soloAdmin, controlador.listarGestion);
router.post('/urls-subida', ...soloAdmin, controlador.urlsSubida);
router.post('/', ...soloAdmin, controlador.crear);
router.put('/:id', ...soloAdmin, controlador.actualizar);
router.patch('/:id/estado', ...soloAdmin, controlador.cambiarEstado);
router.delete('/:id', ...soloAdmin, controlador.eliminar);

router.get('/:id', controlador.obtener);

module.exports = router;
