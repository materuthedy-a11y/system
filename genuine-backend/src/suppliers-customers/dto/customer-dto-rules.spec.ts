import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCustomerDto } from './create-customer.dto';
import { UpdateCustomerDto } from './update-customer.dto';

const valid = {
  name: 'Juma Store',
  customerType: 'RETAIL',
  email: 'juma@example.test',
  phone: '+255712345678',
  creditLimit: 0,
  paymentTerms: 'COD',
  openingBalance: 0,
  isActive: true,
};

async function errorsFor<T extends object>(cls: new () => T, body: object) {
  const dto = plainToInstance(cls, body);
  const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  const messages = errors.flatMap((error) => [
    ...Object.values(error.constraints ?? {}),
    ...(error.children ?? []).flatMap((child) =>
      (child.children ?? []).flatMap((leaf) => Object.values(leaf.constraints ?? {})),
    ),
  ]);
  return { dto, messages };
}

describe('Customer DTO rules (Phase 22)', () => {
  it('rejects a blank or one-letter name and trims surrounding spaces', async () => {
    expect((await errorsFor(CreateCustomerDto, { ...valid, name: '   ' })).messages).toContain(
      'Customer name must be at least 2 characters',
    );
    const { dto, messages } = await errorsFor(CreateCustomerDto, { ...valid, name: '  Juma  ' });
    expect(messages).toEqual([]);
    expect(dto.name).toBe('Juma');
  });

  it("accepts a phone exported with the CSV text guard (') and stores it without it", async () => {
    const { dto, messages } = await errorsFor(CreateCustomerDto, {
      ...valid,
      phone: "'+255712345678",
    });
    expect(messages).toEqual([]);
    expect(dto.phone).toBe('+255712345678');
  });

  it('rejects formula-like or non-numeric phone numbers', async () => {
    for (const phone of ['=+255712345678', 'abc']) {
      expect((await errorsFor(CreateCustomerDto, { ...valid, phone })).messages).toContain(
        'Enter a valid phone number, e.g. +255 712 345 678',
      );
    }
  });

  it('requires complete contacts on edit, because edits replace the whole list', async () => {
    const { messages } = await errorsFor(UpdateCustomerDto, { contacts: [{}] });
    expect(messages).toEqual(
      expect.arrayContaining(['Contact first name is required', 'Contact last name is required']),
    );
  });
});
