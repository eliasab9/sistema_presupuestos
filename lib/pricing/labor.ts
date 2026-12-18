import type { LaborPricing, LaborWorkType } from '@/types/budget';

/**
 * Lista de precios de motores IP55, 4 polos, 1500 rpm (planilla "Lista de precios
 * motores", 18/12/2026). La potencia de la planilla está en CV y se toma como HP.
 *
 * De acá salen bobinado y mantenimiento de motores y bombas, en dólares:
 *   U$S = lista × 0,2 / 0,7 × factor   (bobinado 0,6 · motor 0,3 · bomba 0,4)
 * y eso por el TC del presupuesto. NO lleva el `USD_FACTOR` (0,65) de los
 * repuestos: la fórmula de la planilla ya trae su propio margen.
 *
 * 0,25, 0,5 y 12,5 HP no están en la planilla y se interpolan (marcadas abajo).
 * 50 CV figura dos veces (11.508 y 8.707): el usuario eligió 11.508.
 */
export const MOTOR_LIST_PRICE_USD: { powerHP: number; listPriceUSD: number }[] = [
  { powerHP: 0.25, listPriceUSD: 476 },  // interpolado: recta de 0,75 a 1 CV
  { powerHP: 0.5,  listPriceUSD: 505 },  // interpolado: recta de 0,75 a 1 CV
  { powerHP: 0.75, listPriceUSD: 534 },
  { powerHP: 1,    listPriceUSD: 563 },
  { powerHP: 1.5,  listPriceUSD: 707 },
  { powerHP: 2,    listPriceUSD: 850 },
  { powerHP: 3,    listPriceUSD: 1000 },
  { powerHP: 4,    listPriceUSD: 1130 },
  { powerHP: 5.5,  listPriceUSD: 1432 },
  { powerHP: 7.5,  listPriceUSD: 1954 },
  { powerHP: 10,   listPriceUSD: 2290 },
  { powerHP: 12.5, listPriceUSD: 2917 }, // interpolado: entre 10 y 15 CV
  { powerHP: 15,   listPriceUSD: 3544 },
  { powerHP: 20,   listPriceUSD: 4062 },
  { powerHP: 25,   listPriceUSD: 5488 },
  { powerHP: 30,   listPriceUSD: 6243 },
  { powerHP: 40,   listPriceUSD: 8271 },
  { powerHP: 50,   listPriceUSD: 11508 },
  { powerHP: 60,   listPriceUSD: 12478 },
  { powerHP: 75,   listPriceUSD: 15579 },
  { powerHP: 100,  listPriceUSD: 21263 },
  { powerHP: 125,  listPriceUSD: 22443 },
  { powerHP: 150,  listPriceUSD: 26679 },
  { powerHP: 180,  listPriceUSD: 32277 },
  { powerHP: 220,  listPriceUSD: 35968 },
  { powerHP: 250,  listPriceUSD: 41457 },
  { powerHP: 270,  listPriceUSD: 44551 },
];

/** Parte de la lista que se toma como base: `lista × 0,2 / 0,7`. */
export const LIST_PRICE_SHARE = 0.2;
export const LIST_PRICE_DIVISOR = 0.7;

/** Factor final de cada trabajo que se cotiza desde la lista. */
export const LIST_PRICE_FACTORS: Partial<Record<LaborWorkType, number>> = {
  winding: 0.6,
  motor_maintenance: 0.3,
  pump_maintenance: 0.4,
};

// Precios fijos en pesos por HP. Desde la lista de precios de motores, el
// bobinado y el mantenimiento de motores y bombas salen de
// `MOTOR_LIST_PRICE_USD`: de esta tabla se usan sólo reductor, balanceo y
// cambio de aceite. Las columnas viejas quedan como referencia histórica.
export const LABOR_PRICING: LaborPricing[] = [
  { powerHP: 0.25, motorNewUSD: 62, windingARS: 107015, motorMaintenanceARS: 35671, pumpMaintenanceARS: 53507, reducerMaintenanceARS: 71344, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 0.5, motorNewUSD: 79, windingARS: 135578, motorMaintenanceARS: 45192, pumpMaintenanceARS: 67790, reducerMaintenanceARS: 90386, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 0.75, motorNewUSD: 100, windingARS: 170919, motorMaintenanceARS: 56974, pumpMaintenanceARS: 85459, reducerMaintenanceARS: 113946, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 1, motorNewUSD: 107, windingARS: 181823, motorMaintenanceARS: 60609, pumpMaintenanceARS: 90912, reducerMaintenanceARS: 121216, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 1.5, motorNewUSD: 133, windingARS: 224669, motorMaintenanceARS: 74889, pumpMaintenanceARS: 112334, reducerMaintenanceARS: 149780, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 2, motorNewUSD: 159, windingARS: 158920, motorMaintenanceARS: 89525, pumpMaintenanceARS: 134287, reducerMaintenanceARS: 179049, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 3, motorNewUSD: 202, windingARS: 202558, motorMaintenanceARS: 114108, pumpMaintenanceARS: 171162, reducerMaintenanceARS: 228216, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 4, motorNewUSD: 231, windingARS: 231921, motorMaintenanceARS: 130649, pumpMaintenanceARS: 195972, reducerMaintenanceARS: 261297, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 5.5, motorNewUSD: 280, windingARS: 281254, motorMaintenanceARS: 158439, pumpMaintenanceARS: 237660, reducerMaintenanceARS: 316880, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 7.5, motorNewUSD: 365, windingARS: 367460, motorMaintenanceARS: 207003, pumpMaintenanceARS: 310504, reducerMaintenanceARS: 414006, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 10, motorNewUSD: 429, windingARS: 431357, motorMaintenanceARS: 242999, pumpMaintenanceARS: 364498, reducerMaintenanceARS: 485997, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 12.5, motorNewUSD: 498, windingARS: 499695, motorMaintenanceARS: 281496, pumpMaintenanceARS: 422243, reducerMaintenanceARS: 562990, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 15, motorNewUSD: 718, windingARS: 721415, motorMaintenanceARS: 406398, pumpMaintenanceARS: 609595, reducerMaintenanceARS: 812794, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 20, motorNewUSD: 852, windingARS: 855426, motorMaintenanceARS: 481891, pumpMaintenanceARS: 722835, reducerMaintenanceARS: 963780, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 25, motorNewUSD: 1097, windingARS: 1102877, motorMaintenanceARS: 621288, pumpMaintenanceARS: 931932, reducerMaintenanceARS: 1242574, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 30, motorNewUSD: 1208, windingARS: 1213482, motorMaintenanceARS: 683595, pumpMaintenanceARS: 1025392, reducerMaintenanceARS: 1367189, balancingARS: 169000, oilChangeARS: 52000 },
  { powerHP: 40, motorNewUSD: 1643, windingARS: 1651488, motorMaintenanceARS: 930339, pumpMaintenanceARS: 1395507, reducerMaintenanceARS: 1860677, balancingARS: 234000, oilChangeARS: 52000 },
  { powerHP: 50, motorNewUSD: 1999, windingARS: 2009021, motorMaintenanceARS: 1131749, pumpMaintenanceARS: 1697623, reducerMaintenanceARS: 2263498, balancingARS: 234000, oilChangeARS: 52000 },
  { powerHP: 60, motorNewUSD: 2226, windingARS: 2236384, motorMaintenanceARS: 1259829, pumpMaintenanceARS: 1889745, reducerMaintenanceARS: 2519659, balancingARS: 234000, oilChangeARS: 52000 },
  { powerHP: 75, motorNewUSD: 3186, windingARS: 3201461, motorMaintenanceARS: 1803490, pumpMaintenanceARS: 2705235, reducerMaintenanceARS: 3606980, balancingARS: 234000, oilChangeARS: 52000 },
  { powerHP: 100, motorNewUSD: 4141, windingARS: 4159708, motorMaintenanceARS: 2343302, pumpMaintenanceARS: 3514953, reducerMaintenanceARS: 4686605, balancingARS: 234000, oilChangeARS: 52000 },
  { powerHP: 125, motorNewUSD: 4598, windingARS: 4619631, motorMaintenanceARS: 2602392, pumpMaintenanceARS: 3903589, reducerMaintenanceARS: 5204784, balancingARS: 234000, oilChangeARS: 52000 },
  { powerHP: 150, motorNewUSD: 7354, windingARS: 7389174, motorMaintenanceARS: 4162568, pumpMaintenanceARS: 6243852, reducerMaintenanceARS: 8325136, balancingARS: 234000, oilChangeARS: 52000 },
  { powerHP: 180, motorNewUSD: 7895, windingARS: 7932377, motorMaintenanceARS: 4468573, pumpMaintenanceARS: 6702857, reducerMaintenanceARS: 8937144, balancingARS: 234000, oilChangeARS: 52000 },
  { powerHP: 220, motorNewUSD: 8438, windingARS: 8478715, motorMaintenanceARS: 4776342, pumpMaintenanceARS: 7164513, reducerMaintenanceARS: 9552686, balancingARS: 234000, oilChangeARS: 52000 },
];
