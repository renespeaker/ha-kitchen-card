import test from 'node:test';
import assert from 'node:assert/strict';
import { findDevices, mapRoles, phase, overview, refills, humanize, finishInSeconds, stepFinish, alarmText, startData, duration } from '../src/logic.js';
import { hass, NOW } from './fixture.mjs';

test('Geräte werden über die Programme erkannt', () => {
  const d = findDevices(hass, {});
  assert.deepEqual(Object.keys(d).sort(), ['cooktop', 'dishwasher', 'dryer', 'oven', 'washer']);
  assert.equal(d.oven.roles.cavity, 'sensor.backofen_aktuelle_garraumtemperatur');
  assert.equal(d.dishwasher.roles.salt, 'sensor.geschirrspuler_salz_fast_leer');
  assert.equal(d.washer.roles.spin, 'select.waschmaschine_schleuderdrehzahl');
  assert.equal(d.dryer.roles.finished, 'sensor.trockner_trocknungsvorgang_abgeschlossen');
  assert.equal(d.cooktop.roles.alarm, 'number.kochfeld_wecker');
});

test('Gerätename und eigene Entitäten aus der Konfiguration', () => {
  const d = findDevices(hass, { devices: { oven: { device: 'backofen', entities: { door: 'sensor.x' } }, dryer: false } });
  assert.equal(d.oven.device_id, 'oven');
  assert.equal(d.oven.roles.door, 'sensor.x');
  assert.equal(d.dryer, undefined);
});

test('Rollen nur aus passender Domäne', () => {
  const r = mapRoles([{ entity_id: 'binary_sensor.w_door', translation_key: 'door' }, { entity_id: 'sensor.w_tur', translation_key: 'door' }]);
  assert.equal(r.door, 'sensor.w_tur');
});

test('Betriebszustand', () => {
  const d = findDevices(hass, {});
  assert.equal(phase(hass.states, d.oven.roles), 'laeuft');
  assert.equal(phase(hass.states, d.cooktop.roles), 'aus');
  assert.equal(phase(hass.states, d.dryer.roles), 'fertig');
  assert.equal(phase({ 'sensor.o': { state: 'unavailable' } }, { state: 'sensor.o' }), 'offline');
});

test('Kopfzeile', () => {
  const d = findDevices(hass, {});
  const ov = overview(d, hass.states, NOW);
  assert.equal(ov.title, 'Backofen heizt · noch 18 Min.');
  assert.equal(ov.level, 'oven');
  assert.match(ov.sub, /Geschirrspüler bis 23:41/);
  assert.match(ov.sub, /Waschmaschine bis 23:55/);
  assert.match(ov.sub, /Trockner fertig/);
  assert.match(ov.sub, /Salz und i-Dos 2 nachfüllen/);
  assert.deepEqual(ov.finishes.map((f) => f.time), ['23:20', '23:41', '23:55']);
});

test('Alles aus', () => {
  assert.equal(overview({}, {}, NOW).title, 'Alles aus');
});

test('Nachfüllen', () => {
  const d = findDevices(hass, {});
  assert.deepEqual(refills('dishwasher', hass.states, d.dishwasher.roles).map((r) => [r.name, r.low]), [['Salz', true], ['Klarspüler', false]]);
});

test('Lesbare Namen ohne Übersetzung', () => {
  assert.equal(humanize('laundry_care_washer_program_cotton'), 'Cotton');
  assert.equal(humanize('laundry_care_washer_enum_type_temperature_g_c_40'), '40');
  assert.equal(humanize('laundry_care_washer_enum_type_spin_speed_r_p_m_1400'), '1400');
});

test('Zeiten', () => {
  assert.equal(duration(18), '18 Min.');
  assert.equal(duration(65), '1 Std. 05 Min.');
  assert.equal(alarmText(300), '5:00');
  assert.equal(alarmText(3725), '1:02:05');
  assert.equal(finishInSeconds('07:00', NOW), (7 * 60 + 58) * 60);
  assert.equal(finishInSeconds(null, NOW), 0);
  assert.equal(stepFinish(null, 1, NOW), '00:30');
  assert.equal(stepFinish('07:00', -1, NOW), '06:30');
  assert.equal(stepFinish(null, -1, NOW), null);
});

test('Startdaten für Home Connect', () => {
  const d = startData('washer', 'wm', { program: 'laundry_care_washer_program_cotton', temperature: 't40', spin: 's1400', vario: 'v', finish: '07:00' }, NOW);
  assert.deepEqual(d, {
    device_id: 'wm', affects_to: 'active_program', program: 'laundry_care_washer_program_cotton',
    laundry_care_washer_option_temperature: 't40', laundry_care_washer_option_spin_speed: 's1400', laundry_care_common_option_vario_perfect: 'v',
    b_s_h_common_option_finish_in_relative: 28680,
  });
  assert.deepEqual(startData('dryer', 'tr', { program: 'p', drying_target: 'x', finish: null }, NOW), { device_id: 'tr', affects_to: 'active_program', program: 'p', laundry_care_dryer_option_drying_target: 'x' });
});

test('Optionen ohne US-Doppelungen und kurz', async () => {
  const { cleanOptions, shortLabel } = await import('../src/logic.js');
  const t = (x) => `laundry_care_washer_enum_type_temperature_${x}`;
  assert.deepEqual(cleanOptions([t('cold'), t('g_c_20'), t('ul_cold'), t('ul_warm')]), [t('cold'), t('g_c_20')]);
  assert.equal(shortLabel('40 °C Kleidung'), '40 °C');
  assert.equal(shortLabel('Eco perfect'), 'Eco');
});

test('Kopfzeile ohne laufendes Gerät nennt nicht alles als aus', () => {
  const states = { 'sensor.o': { state: 'inactive' }, 'sensor.s': { state: 'present' } };
  const ov = overview({ oven: { name: 'Backofen', roles: { state: 'sensor.o' } }, dishwasher: { name: 'Geschirrspüler', roles: { state: 'sensor.o', salt: 'sensor.s' } } }, states, NOW);
  assert.equal(ov.title, 'Alles aus');
  assert.equal(ov.sub, 'Salz nachfüllen');
});

test('Wecker zählt ab letzter Meldung selbst herunter', async () => {
  const { alarmLeft } = await import('../src/logic.js');
  const t0 = Date.parse('2026-12-16T22:00:00Z');
  const o = { state: '600', last_updated: '2026-12-16T22:00:00Z' };
  assert.equal(alarmLeft(o, t0), 600);
  assert.equal(alarmLeft(o, t0 + 90_000), 510);
  assert.equal(alarmLeft(o, t0 + 900_000), 0);
  assert.equal(alarmLeft({ state: '0' }, t0), 0);
  assert.equal(alarmLeft({ state: 'unavailable' }, t0), 0);
  assert.equal(alarmLeft(null, t0), 0);
});
