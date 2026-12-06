export const TIMEZONES = [
  ["America/Sao_Paulo", "Brasília (SP, RJ, MG, Sul, GO, DF…)"],
  ["America/Bahia", "Bahia"],
  ["America/Fortaleza", "Fortaleza (CE, RN, PB, PI, MA)"],
  ["America/Recife", "Recife (PE)"],
  ["America/Maceio", "Maceió (AL, SE)"],
  ["America/Belem", "Belém (PA leste, AP)"],
  ["America/Santarem", "Santarém (PA oeste)"],
  ["America/Araguaina", "Araguaína (TO)"],
  ["America/Cuiaba", "Cuiabá (MT)"],
  ["America/Campo_Grande", "Campo Grande (MS)"],
  ["America/Manaus", "Manaus (AM)"],
  ["America/Porto_Velho", "Porto Velho (RO)"],
  ["America/Boa_Vista", "Boa Vista (RR)"],
  ["America/Rio_Branco", "Rio Branco (AC)"],
  ["America/Noronha", "Fernando de Noronha"],
] as const;
export type TimezoneId = (typeof TIMEZONES)[number][0];
export const TIMEZONE_IDS = TIMEZONES.map(([id]) => id) as [TimezoneId, ...TimezoneId[]];
