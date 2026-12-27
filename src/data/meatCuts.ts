import type { MeatCutTemplate } from '../types';

export const DEFAULT_COMPANY_HEADER = {
  companyName: 'AUTOMERCADO EUROPA',
  companyRif: 'J-50365323-0',
  companyAddress:
    'AV. INTERCOMUNAL CENTRO COMERCIAL MERCATRADONA, SAN FERNANDO DE APURE',
};

export const INITIAL_MEAT_CUTS: MeatCutTemplate[] = [
  { id: 'cut-molida', name: 'CARNE MOLIDA KG', dataCode: '0000001956', defaultPrice: 9.5, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-bisteck', name: 'CARNE DE BISTECK KG', dataCode: '00004662', defaultPrice: 9.5, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-canal', name: 'CARNE EN CANAL KG', dataCode: '0000002065', defaultPrice: 4.9, defaultCountKg: false, unitLabel: 'Kg' },
  { id: 'cut-costilla', name: 'COSTILLAS DE RES KG', dataCode: '0000001950', defaultPrice: 5.8, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-entera', name: 'CARNE ENTERA KG', dataCode: '0000001203', defaultPrice: 9.5, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-mechar', name: 'CARNE PARA MECHAR KG', dataCode: '0000001205', defaultPrice: 9.5, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-chuleta', name: 'CHULETA DE RES KG', dataCode: '0000001955', defaultPrice: 8.85, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-hueso-red', name: 'HUESO REDONDO KG', dataCode: '0000001952', defaultPrice: 6.7, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-hueso-rojo', name: 'HUESO ROJO KG', dataCode: '0000001953', defaultPrice: 2.6, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-mascotas', name: 'ALIMENTO PARA MASCOTAS KG', dataCode: '00005780', defaultPrice: 1.5, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-pecho', name: 'PECHO DE RES KG', dataCode: '0000001954', defaultPrice: 8.6, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-solomo', name: 'BISTECK DE SOLOMO KG', dataCode: '0000001171', defaultPrice: 10.7, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-guisar', name: 'CARNE PARA GUISAR KG', dataCode: '0000001208', defaultPrice: 9.5, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-molida-pecho', name: 'CARNE MOLIDA PECHO KG', dataCode: '0000001198', defaultPrice: 8.6, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-lomito', name: 'LOMITO KG', dataCode: '0000001947', defaultPrice: 11.0, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-punta', name: 'PUNTA TRASERA KG', dataCode: '0000001949', defaultPrice: 10.7, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-molida-magra', name: 'CARNE MOLIDA MAGRA KG', dataCode: '0000001200', defaultPrice: 12.0, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-espanola', name: 'CORTE A LA ESPAÑOLA KG', dataCode: '00008323', defaultPrice: 7.28, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-tomahawk', name: 'TOMAHAWK KG', dataCode: '00007386', defaultPrice: 17.3, defaultCountKg: true, unitLabel: 'Kg' },
  { id: 'cut-higado', name: 'HIGADO DE RES (TRASTE)', dataCode: '0000001948', defaultPrice: 4.7, defaultCountKg: false, unitLabel: 'Kg' },
  { id: 'cut-mondongo', name: 'MONDONGO (TRASTE)', dataCode: '0000002110', defaultPrice: 8.85, defaultCountKg: false, unitLabel: 'Kg' },
  { id: 'cut-lengua', name: 'LENGUA DE RES (UND)', dataCode: '0000002108', defaultPrice: 6.5, defaultCountKg: false, unitLabel: 'Und' },
  { id: 'cut-corazon', name: 'CORAZON DE RES (TRASTE)', dataCode: '0000002109', defaultPrice: 4.1, defaultCountKg: false, unitLabel: 'Kg' },
  { id: 'cut-rinon', name: 'RIÑON DE RES (PAR)', dataCode: '00006740', defaultPrice: 1.0, defaultCountKg: false, unitLabel: 'Par' },
  { id: 'cut-pajarilla', name: 'PAJARILLA (TRASTE)', dataCode: '00006741', defaultPrice: 1.65, defaultCountKg: false, unitLabel: 'Kg' },
  { id: 'cut-bofe', name: 'BOFE (TRASTE)', dataCode: '887', defaultPrice: 1.35, defaultCountKg: false, unitLabel: 'Kg' },
];
