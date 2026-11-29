import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Business } from '../common/decorators/business.decorator';
import { UserId } from '../common/decorators/auth.decorator';
import { RequirePermission } from '../common/decorators/permission.decorator';
import { CollectionsService } from './collections.service';
import {
  DebtorQueryDto,
  OptOutDto,
  PaymentInstructionsDto,
  PreferenceDto,
  ReminderListQueryDto,
  ScheduleDto,
  SendReminderDto,
} from './dto/collections.dto';

@Controller('collections')
export class CollectionsController {
  constructor(private readonly collections: CollectionsService) {}

  @Get('debtors')
  @RequirePermission('collections.view')
  debtors(@Business() businessId: string, @Query() query: DebtorQueryDto) {
    return this.collections.getDebtors(businessId, query);
  }

  @Get('aging')
  @RequirePermission('collections.view')
  aging(@Business() businessId: string) {
    return this.collections.getAging(businessId);
  }

  @Get('debtors/:customerId')
  @RequirePermission('collections.view')
  debtorDetail(@Business() businessId: string, @Param('customerId') customerId: string) {
    return this.collections.getDebtorDetail(businessId, customerId);
  }

  @Get('recommendations')
  @RequirePermission('collections.view')
  recommendations(@Business() businessId: string) {
    return this.collections.getRecommendations(businessId);
  }

  @Get('templates')
  @RequirePermission('collections.view')
  templates() {
    return this.collections.listTemplates();
  }

  @Post('reminders/send')
  @RequirePermission('collections.manage')
  send(@Business() businessId: string, @UserId() userId: string, @Body() dto: SendReminderDto) {
    return this.collections.sendReminders(businessId, userId, dto);
  }

  @Get('reminders')
  @RequirePermission('collections.view')
  reminders(@Business() businessId: string, @Query() query: ReminderListQueryDto) {
    return this.collections.reminderHistory(businessId, query);
  }

  @Post('reminders/:id/cancel')
  @RequirePermission('collections.manage')
  cancel(@Business() businessId: string, @Param('id') id: string) {
    return this.collections.cancelReminder(businessId, id);
  }

  @Post('customers/:customerId/opt-out')
  @RequirePermission('collections.manage')
  optOut(
    @Business() businessId: string,
    @UserId() userId: string,
    @Param('customerId') customerId: string,
    @Body() dto: OptOutDto,
  ) {
    return this.collections.setOptOut(businessId, customerId, userId, dto);
  }

  @Delete('customers/:customerId/opt-out')
  @RequirePermission('collections.manage')
  optIn(@Business() businessId: string, @UserId() userId: string, @Param('customerId') customerId: string) {
    return this.collections.clearOptOut(businessId, customerId, userId);
  }

  @Patch('customers/:customerId/preference')
  @RequirePermission('collections.manage')
  preference(
    @Business() businessId: string,
    @Param('customerId') customerId: string,
    @Body() dto: PreferenceDto,
  ) {
    return this.collections.updatePreference(businessId, customerId, dto);
  }

  @Get('match-payment')
  @RequirePermission('collections.view', 'payments.view')
  matchPayment(@Business() businessId: string, @Query('query') query: string) {
    return this.collections.matchPaymentReference(businessId, query || '');
  }

  @Get('payment-instructions')
  @RequirePermission('collections.view', 'collections.configure')
  paymentInstructions(@Business() businessId: string) {
    return this.collections.getPaymentInstructions(businessId);
  }

  @Put('payment-instructions')
  @RequirePermission('collections.configure')
  updatePaymentInstructions(
    @Business() businessId: string,
    @UserId() userId: string,
    @Body() dto: PaymentInstructionsDto,
  ) {
    return this.collections.updatePaymentInstructions(businessId, userId, dto);
  }

  @Get('schedule')
  @RequirePermission('collections.view', 'collections.configure')
  schedule(@Business() businessId: string) {
    return this.collections.getSchedule(businessId);
  }

  @Put('schedule')
  @RequirePermission('collections.configure')
  updateSchedule(
    @Business() businessId: string,
    @UserId() userId: string,
    @Body() dto: ScheduleDto,
  ) {
    return this.collections.updateSchedule(businessId, userId, dto);
  }
}
