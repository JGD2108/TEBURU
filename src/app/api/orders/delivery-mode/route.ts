import { handleServiceDelivery } from '../service-delivery-handler';

export async function PATCH(request: Request) {
  return handleServiceDelivery(request, true);
}
