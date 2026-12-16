// Beispieldaten wie bei René am 16.12.2026 abends (Entitäts-IDs aus seiner Installation, Zustände ausgedacht).
export const NOW = new Date('2026-12-16T23:02:00+01:00');
const at = (min) => new Date(NOW.getTime() + min * 60000).toISOString();

const E = [];
const S = {};
function add(dev, id, key, state, attributes = {}, changed = -20) {
  E.push({ entity_id: id, device_id: dev, platform: 'home_connect', translation_key: key });
  S[id] = { entity_id: id, state: String(state), attributes, last_changed: at(changed), last_updated: at(changed) };
}

const OVEN_PROGS = ['hot_air', 'top_bottom_heating', 'hot_air_grilling', 'pizza_setting', 'microwave_600_watt', 'keep_warm', 'hot_air_eco', 'slow_cook'].map((p) => `cooking_oven_program_heating_mode_${p}`);
add('oven', 'switch.backofen_power', 'power', 'on', {}, -24);
add('oven', 'switch.backofen_childlock', 'child_lock', 'off');
add('oven', 'sensor.backofen_operation_state', 'operation_state', 'run', {}, -22);
add('oven', 'sensor.backofen_tur', 'door', 'closed', {}, -23);
add('oven', 'sensor.backofen_programm_fortschritt', 'program_progress', 55);
add('oven', 'sensor.backofen_programm_endzeit', 'program_finish_time', at(18));
add('oven', 'sensor.backofen_aktuelle_garraumtemperatur', 'oven_current_cavity_temperature', 178, { unit_of_measurement: '°C' });
add('oven', 'select.backofen_aktives_programm', 'active_program', OVEN_PROGS[0], { options: OVEN_PROGS });
add('oven', 'button.backofen_programm_pausieren', 'pause_program', 'unknown');
add('oven', 'button.backofen_programm_fortsetzen', 'resume_program', 'unknown');
add('oven', 'button.backofen_programm_stoppen', 'stop_program', 'unknown');
add('oven', 'number.backofen_wecker', 'alarm_clock', 0, { min: 0, max: 86340 });
add('oven', 'light.backofen_innenbeleuchtung', 'internal_light', 'off');
add('oven', 'binary_sensor.backofen_fernstart', 'remote_start', 'off');

const DW_PROGS = ['eco_50', 'auto_2', 'intensiv_70', 'quick_45', 'super_60', 'night_wash', 'pre_rinse', 'machine_care'].map((p) => `dishcare_dishwasher_program_${p}`);
add('dw', 'switch.geschirrspuler_power', 'power', 'on', {}, -49);
add('dw', 'switch.geschirrspuler_stille_auf_abruf', 'silence_on_demand', 'off');
add('dw', 'sensor.geschirrspuler_betriebszustand', 'operation_state', 'run', {}, -48);
add('dw', 'sensor.geschirrspuler_tur', 'door', 'closed', {}, -49);
add('dw', 'sensor.geschirrspuler_programm_fortschritt', 'program_progress', 64);
add('dw', 'sensor.geschirrspuler_programm_endzeit', 'program_finish_time', at(39));
add('dw', 'select.geschirrspuler_aktives_programm', 'active_program', DW_PROGS[0], { options: DW_PROGS });
add('dw', 'sensor.geschirrspuler_salz_fast_leer', 'salt_nearly_empty', 'present');
add('dw', 'sensor.geschirrspuler_klarspuler_fast_leer', 'rinse_aid_nearly_empty', 'off');
add('dw', 'binary_sensor.geschirrspuler_fernstart', 'remote_start', 'on');

add('hob', 'switch.kochfeld_power', 'power', 'off', {}, -200);
add('hob', 'switch.kochfeld_childlock', 'child_lock', 'on');
add('hob', 'sensor.kochfeld_operation_state', 'operation_state', 'inactive', {}, -200);
add('hob', 'number.kochfeld_wecker', 'alarm_clock', 0, { min: 0, max: 5940 });

const WM_PROGS = ['cotton', 'cotton_cotton_eco', 'mix', 'easy_care', 'auto_30', 'auto_40', 'dark_wash', 'wool', 'super_153045_super_15', 'shirts_blouses', 'mix_night_wash', 'drum_clean'].map((p) => `laundry_care_washer_program_${p}`);
add('wm', 'switch.waschmaschine_power', 'power', 'on', {}, -60);
add('wm', 'sensor.waschmaschine_betriebszustand', 'operation_state', 'run', {}, -58);
add('wm', 'sensor.waschmaschine_tur', 'door', 'locked');
add('wm', 'sensor.waschmaschine_programm_fortschritt', 'program_progress', 72);
add('wm', 'sensor.waschmaschine_programm_endzeit', 'program_finish_time', at(53));
add('wm', 'select.waschmaschine_aktives_programm', 'active_program', WM_PROGS[0], { options: WM_PROGS });
add('wm', 'select.waschmaschine_ausgewahltes_programm', 'selected_program', WM_PROGS[0], { options: WM_PROGS });
add('wm', 'select.waschmaschine_temperatur', 'washer_temperature', 'laundry_care_washer_enum_type_temperature_g_c_40', { options: ['cold', 'g_c_20', 'g_c_30', 'g_c_40', 'g_c_60', 'g_c_90'].map((t) => `laundry_care_washer_enum_type_temperature_${t}`) });
add('wm', 'select.waschmaschine_schleuderdrehzahl', 'spin_speed', 'laundry_care_washer_enum_type_spin_speed_r_p_m_1400', { options: ['off', 'r_p_m_800', 'r_p_m_1000', 'r_p_m_1200', 'r_p_m_1400'].map((t) => `laundry_care_washer_enum_type_spin_speed_${t}`) });
add('wm', 'select.waschmaschine_vario_perfect', 'vario_perfect', 'laundry_care_common_enum_type_vario_perfect_eco_perfect', { options: ['off', 'eco_perfect', 'speed_perfect'].map((t) => `laundry_care_common_enum_type_vario_perfect_${t}`) });
add('wm', 'sensor.waschmaschine_niedriger_fullstand_von_i_dos_1', 'poor_i_dos_1_fill_level', 'off');
add('wm', 'sensor.waschmaschine_niedriger_fullstand_von_i_dos_2', 'poor_i_dos_2_fill_level', 'present');
add('wm', 'binary_sensor.waschmaschine_fernstart', 'remote_start', 'on');
add('wm', 'button.waschmaschine_programm_stoppen', 'stop_program', 'unknown');

add('tr', 'sensor.trockner_betriebszustand', 'operation_state', 'finished', {}, -112);
add('tr', 'sensor.trockner_tur', 'door', 'closed');
add('tr', 'sensor.trockner_programm_fortschritt', 'program_progress', 'unavailable');
add('tr', 'select.trockner_trocknungsziel', 'drying_target', 'laundry_care_dryer_enum_type_drying_target_cupboard_dry', { options: ['iron_dry', 'cupboard_dry', 'extra_dry'].map((t) => `laundry_care_dryer_enum_type_drying_target_${t}`) });
add('tr', 'sensor.trockner_trocknungsvorgang_abgeschlossen', 'drying_process_finished', 'present');

export const hass = {
  states: S,
  entities: Object.fromEntries(E.map((e) => [e.entity_id, e])),
  devices: {
    oven: { id: 'oven', name: 'Backofen' },
    dw: { id: 'dw', name: 'Geschirrspüler' },
    hob: { id: 'hob', name: 'Kochfeld' },
    wm: { id: 'wm', name: 'Waschmaschine' },
    tr: { id: 'tr', name: 'Trockner' },
  },
};
