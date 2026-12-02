export type ReminderStage = 'DUE_SOON' | 'DUE_DATE' | 'EARLY_OVERDUE' | 'OVERDUE' | 'LONG_OVERDUE';

export type ReminderChannel = 'EMAIL' | 'SMS';
export type ReminderLanguage = 'sw' | 'en';

export interface ReminderVariables {
  customerName: string;
  businessName: string;
  invoiceNumber?: string;
  invoiceCount?: number;
  balance: string;
  totalBalance?: string;
  currency: string;
  dueDate?: string;
  daysOverdue: number;
  businessPhone?: string;
  businessEmail?: string;
}

interface StageCopy {
  sms: Record<ReminderLanguage, string>;
  emailSubject: Record<ReminderLanguage, string>;
  emailBody: Record<ReminderLanguage, string>;
}

const STAGE_COPY: Record<ReminderStage, StageCopy> = {
  DUE_SOON: {
    sms: {
      sw: 'Habari {{customerName}}, tunakukumbusha kuwa malipo ya ankara {{invoiceNumber}} ya {{currency}} {{balance}} yanastahili tarehe {{dueDate}}. Asante. — {{businessName}}',
      en: 'Hi {{customerName}}, this is a reminder that payment for invoice {{invoiceNumber}} of {{currency}} {{balance}} is due on {{dueDate}}. Thank you. — {{businessName}}',
    },
    emailSubject: {
      sw: 'Ukumbusho wa malipo — ankara {{invoiceNumber}}',
      en: 'Payment reminder — invoice {{invoiceNumber}}',
    },
    emailBody: {
      sw: `<p>Habari <strong>{{customerName}}</strong>,</p><p>Tunakukumbusha kuwa malipo ya ankara <strong>{{invoiceNumber}}</strong> yanastahili tarehe <strong>{{dueDate}}</strong>.</p><p><strong>Kiasi kinachodaiwa:</strong> {{currency}} {{balance}}</p><p>Tafadhali hakikisha malipo yamefanywa kwa wakati. Asante kwa biashara yako.</p><p>{{businessName}}{{#if businessPhone}}<br>Tel: {{businessPhone}}{{/if}}{{#if businessEmail}}<br>Email: {{businessEmail}}{{/if}}</p>`,
      en: `<p>Dear <strong>{{customerName}}</strong>,</p><p>This is a friendly reminder that payment for invoice <strong>{{invoiceNumber}}</strong> is due on <strong>{{dueDate}}</strong>.</p><p><strong>Amount due:</strong> {{currency}} {{balance}}</p><p>Please ensure payment is made on time. Thank you for your business.</p><p>{{businessName}}{{#if businessPhone}}<br>Tel: {{businessPhone}}{{/if}}{{#if businessEmail}}<br>Email: {{businessEmail}}{{/if}}</p>`,
    },
  },
  DUE_DATE: {
    sms: {
      sw: '{{customerName}}, malipo ya ankara {{invoiceNumber}} ya {{currency}} {{balance}} yanastahili LEO. Tafadhali lipa ili kuepuka kuchelewa. — {{businessName}}',
      en: '{{customerName}}, payment for invoice {{invoiceNumber}} of {{currency}} {{balance}} is due TODAY. Please pay to avoid delays. — {{businessName}}',
    },
    emailSubject: {
      sw: 'Malipo yanastahili leo — ankara {{invoiceNumber}}',
      en: 'Payment due today — invoice {{invoiceNumber}}',
    },
    emailBody: {
      sw: `<p>Habari <strong>{{customerName}}</strong>,</p><p>Malipo ya ankara <strong>{{invoiceNumber}}</strong> yanastahili <strong>LEO</strong>.</p><p><strong>Kiasi kinachodaiwa:</strong> {{currency}} {{balance}}</p><p>Tafadhali fanya malipo mapema iwezekanavyo. — {{businessName}}</p>`,
      en: `<p>Dear <strong>{{customerName}}</strong>,</p><p>Payment for invoice <strong>{{invoiceNumber}}</strong> is due <strong>TODAY</strong>.</p><p><strong>Amount due:</strong> {{currency}} {{balance}}</p><p>Please arrange payment as soon as possible. — {{businessName}}</p>`,
    },
  },
  EARLY_OVERDUE: {
    sms: {
      sw: '{{customerName}}, ankara {{invoiceNumber}} ya {{currency}} {{balance}} imepitwa na malipo kwa siku {{daysOverdue}}. Tafadhali lipa haraka. — {{businessName}}',
      en: '{{customerName}}, invoice {{invoiceNumber}} of {{currency}} {{balance}} is {{daysOverdue}} days overdue. Please pay as soon as possible. — {{businessName}}',
    },
    emailSubject: {
      sw: 'Malipo yaliyochelewa — ankara {{invoiceNumber}}',
      en: 'Overdue payment — invoice {{invoiceNumber}}',
    },
    emailBody: {
      sw: `<p>Habari <strong>{{customerName}}</strong>,</p><p>Ankara <strong>{{invoiceNumber}}</strong> imepitwa na malipo kwa <strong>siku {{daysOverdue}}</strong>.</p><p><strong>Deni lililosalia:</strong> {{currency}} {{balance}}</p><p>Tafadhali lipa mapema. Kama tayari umelipa, tafadhali puuza ujumbe huu. — {{businessName}}</p>`,
      en: `<p>Dear <strong>{{customerName}}</strong>,</p><p>Invoice <strong>{{invoiceNumber}}</strong> is now <strong>{{daysOverdue}} days overdue</strong>.</p><p><strong>Outstanding balance:</strong> {{currency}} {{balance}}</p><p>Please arrange payment promptly. If you have already paid, please disregard this message. — {{businessName}}</p>`,
    },
  },
  OVERDUE: {
    sms: {
      sw: '{{customerName}}, tunakukumbusha tena: deni la ankara {{invoiceNumber}} ni {{currency}} {{balance}}. Imechelewa kwa siku {{daysOverdue}}. Tafadhali wasiliana nasi. — {{businessName}}',
      en: '{{customerName}}, friendly reminder: invoice {{invoiceNumber}} balance is {{currency}} {{balance}}. It is {{daysOverdue}} days overdue. Please contact us. — {{businessName}}',
    },
    emailSubject: {
      sw: 'Ukumbusho wa deni — ankara {{invoiceNumber}}',
      en: 'Outstanding balance reminder — invoice {{invoiceNumber}}',
    },
    emailBody: {
      sw: `<p>Habari <strong>{{customerName}}</strong>,</p><p>Tunakukumbusha kuwa ankara <strong>{{invoiceNumber}}</strong> bado haijalipwa.</p><p><strong>Deni:</strong> {{currency}} {{balance}}<br><strong>Siku zilizopita:</strong> {{daysOverdue}}</p><p>Tafadhali wasiliana nasi ikiwa unahitaji mpango wa malipo. — {{businessName}}</p>`,
      en: `<p>Dear <strong>{{customerName}}</strong>,</p><p>This is a reminder that invoice <strong>{{invoiceNumber}}</strong> remains unpaid.</p><p><strong>Balance:</strong> {{currency}} {{balance}}<br><strong>Days overdue:</strong> {{daysOverdue}}</p><p>Please contact us if you would like to discuss payment arrangements. — {{businessName}}</p>`,
    },
  },
  LONG_OVERDUE: {
    sms: {
      sw: '{{customerName}}, deni la ankara {{invoiceNumber}} ni {{currency}} {{balance}} na limechelewa kwa siku {{daysOverdue}}. Tafadhali lipa au wasiliana nasi mara moja. — {{businessName}}',
      en: '{{customerName}}, your invoice {{invoiceNumber}} balance of {{currency}} {{balance}} is {{daysOverdue}} days overdue. Please pay or contact us immediately. — {{businessName}}',
    },
    emailSubject: {
      sw: 'Notisi ya mwisho — ankara {{invoiceNumber}}',
      en: 'Final notice — invoice {{invoiceNumber}}',
    },
    emailBody: {
      sw: `<p>Habari <strong>{{customerName}}</strong>,</p><p>Licha ya ukumbusho wetu wa awali, ankara <strong>{{invoiceNumber}}</strong> bado haijalipwa.</p><p><strong>Deni:</strong> {{currency}} {{balance}}<br><strong>Siku zilizopita:</strong> {{daysOverdue}}</p><p>Tafadhali wasiliana nasi mara moja ili kutatua jambo hili. — {{businessName}}</p>`,
      en: `<p>Dear <strong>{{customerName}}</strong>,</p><p>Despite previous reminders, invoice <strong>{{invoiceNumber}}</strong> remains unpaid.</p><p><strong>Outstanding balance:</strong> {{currency}} {{balance}}<br><strong>Days overdue:</strong> {{daysOverdue}}</p><p>Please contact us immediately to resolve this matter. — {{businessName}}</p>`,
    },
  },
};

// Customer-level (multi-invoice) variants fall back to invoice templates with
// {{invoiceNumber}} rendered as a summary line — handled in render().

export function reminderStageLabel(stage: ReminderStage): string {
  return stage.replace(/_/g, ' ');
}

export function renderReminderTemplate(
  stage: ReminderStage,
  channel: ReminderChannel,
  language: ReminderLanguage,
  vars: ReminderVariables,
): { subject?: string; body: string } {
  const copy = STAGE_COPY[stage];
  const lang = copy ? language : 'sw';
  const truthy = (v: unknown) => v !== undefined && v !== null && v !== '';
  const render = (text: string) =>
    text
      .replace(
        /\{\{#if\s+([a-zA-Z0-9_.]+)\s*\}\}([\s\S]*?)\{\{\/if\}\}/g,
        (_m, key: string, inner: string) =>
          truthy((vars as unknown as Record<string, unknown>)[key]) ? inner : '',
      )
      .replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key: string) => {
        const value = (vars as unknown as Record<string, unknown>)[key];
        return value === undefined || value === null ? '' : String(value);
      });
  if (channel === 'SMS') return { body: render(copy.sms[lang]) };
  return {
    subject: render(copy.emailSubject[lang]),
    body: render(copy.emailBody[lang]),
  };
}

export function listReminderTemplates() {
  return (Object.keys(STAGE_COPY) as ReminderStage[]).flatMap((stage) =>
    (['EMAIL', 'SMS'] as ReminderChannel[]).flatMap((channel) =>
      (['sw', 'en'] as ReminderLanguage[]).map((language) => {
        const sample: ReminderVariables = {
          customerName: 'Asha Juma',
          businessName: 'Mfumo General Store',
          invoiceNumber: 'INV-00042',
          invoiceCount: 2,
          balance: '150,000',
          totalBalance: '350,000',
          currency: 'TZS',
          dueDate: '15/11/2026',
          daysOverdue: 14,
          businessPhone: '+255700000000',
          businessEmail: 'info@mfumo.co.tz',
        };
        const rendered = renderReminderTemplate(stage, channel, language, sample);
        return {
          stage,
          channel,
          language,
          subject: rendered.subject,
          body: rendered.body,
        };
      }),
    ),
  );
}
