/**
 * Il cliente non ha un account: entra conoscendo targa e telefono del noleggio.
 * La coppia è l'id del documento accessiCliente, che si può aprire ma non elencare.
 */
export const soloCifre = (telefono: string) => telefono.replace(/\D/g, '');
const normalizzaTarga = (targa: string) => targa.toUpperCase().replace(/[^A-Z0-9]/g, '');

export const chiaveAccesso = (targa: string, telefono: string) =>
  `${normalizzaTarga(targa)}_${soloCifre(telefono)}`;

export function creaAccesso(rentalId: string, noleggio: any) {
  return {
    chiave: chiaveAccesso(noleggio.carPlate, noleggio.customerPhone),
    dati: {
      rentalId,
      rentalUid: noleggio.rentalUid,
      targaChiave: normalizzaTarga(noleggio.carPlate),
      carPlate: noleggio.carPlate,
      carModel: noleggio.carModel,
      customerPhone: soloCifre(noleggio.customerPhone),
      endDate: noleggio.endDate,
      status: 'active',
      returned: noleggio.returned ?? false,
      customerNotes: noleggio.customerNotes ?? '',
      rev: 0
    }
  };
}

/** Solo i dati dell'agenzia che servono al cliente, senza email né nome del titolare. */
export const profiloPubblico = (p: any) => ({
  rentName: p.rentName || '',
  whatsapp: p.whatsapp || '',
  airport: p.airport || '',
  officeLocation: p.officeLocation || '',
  officePhoto: p.officePhoto || '',
  ztlInfo: p.ztlInfo || '',
  pois: p.pois || []
});
