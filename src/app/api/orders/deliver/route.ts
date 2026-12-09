import { handleServiceDelivery } from '../service-delivery-handler';

export async function POST(request: Request) {
  return handleServiceDelivery(request, false);
}
