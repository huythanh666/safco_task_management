import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { ReportsController } from './reports.controller';

const router = Router();

router.get('/dashboard', authenticate, ReportsController.dashboard);
router.get('/performance', authenticate, ReportsController.performance);

export default router;
