import express from 'express';
import * as models from '../models/index.js';
import { auth, authorize } from '../middleware/auth.js';
import { loadScope, residents } from './oversight.js';
import { readHostelMap, readRoomDetail } from '../services/hostelMap.js';

const router = express.Router();
router.use(auth);
router.use(authorize(['admin', 'warden', 'associate_warden', 'principal', 'student', 'parent']));

const deps = { models, loadScope, residents };
const read = work => async (req, res) => {
  try {
    res.json({ success: true, data: await work(req) });
  } catch (error) {
    if (!error.status) console.error('Hostel layout request failed:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Unable to load the hostel layout. Try again.' });
  }
};
router.get('/', read(req => readHostelMap(req.user, req.query.hostel, deps)));
router.get('/rooms/:id', read(req => readRoomDetail(req.user, req.params.id, deps)));

export default router;
