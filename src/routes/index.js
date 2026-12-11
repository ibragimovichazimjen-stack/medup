'use strict';
const express = require('express');
const router = express.Router();

router.use('/tests', require('./tests'));
router.use('/auth', require('./auth'));
router.use('/announcements', require('./announcements'));
router.use('/stats', require('./stats'));
router.use('/results', require('./results'));
router.use('/versions', require('./versions'));
router.use('/owner', require('./owner'));

module.exports = router;
