import { Module } from '@nestjs/common';
import { CollectionsController } from './collections.controller';
import { CollectionsService } from './collections.service';
import { DebtCalculationService } from './debt-calculation.service';
import { ReminderSchedulerService } from './reminder-scheduler.service';

@Module({
  controllers: [CollectionsController],
  providers: [CollectionsService, DebtCalculationService, ReminderSchedulerService],
  exports: [CollectionsService, DebtCalculationService],
})
export class CollectionsModule {}
