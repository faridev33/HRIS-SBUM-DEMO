import test from 'node:test';
import assert from 'node:assert/strict';
import { dbErrorMessage, describeDbFailure } from './dbErrors';

test('dbErrorMessage membaca PostgrestError (objek biasa) dan Error biasa', () => {
  assert.equal(
    dbErrorMessage({ code: 'PGRST205', message: 'Could not find the table x' }),
    'Could not find the table x'
  );
  assert.equal(dbErrorMessage(new Error('koneksi putus')), 'koneksi putus');
  assert.equal(dbErrorMessage('gagal'), 'gagal');
});

test('tabel/kolom yang belum ada diarahkan ke migrasi SQL, bukan pesan generik', () => {
  const missingTable = describeDbFailure({
    code: 'PGRST205',
    message: "Could not find the table 'public.payroll_payouts' in the schema cache",
  });
  assert.match(missingTable, /migrasi SQL/i);
  assert.match(missingTable, /payroll_payouts/);

  assert.match(describeDbFailure({ message: 'column employees.id does not exist' }), /migrasi SQL/i);
  assert.match(
    describeDbFailure(new Error('column payroll_payouts.recorded_by_uid does not exist')),
    /migrasi SQL/i
  );
});

test('kegagalan lain tetap memakai pesan izin/koneksi', () => {
  const message = describeDbFailure({ message: 'permission denied for table employees' });
  assert.equal(message, 'Operasi database gagal. Periksa izin akun dan koneksi Anda.');
});
