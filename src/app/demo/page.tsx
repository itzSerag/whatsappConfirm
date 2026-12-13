import { Dashboard } from '@/components/dashboard';
import { demoOrders } from '@/lib/demo';

export default function Demo() {
  return <Dashboard orders={demoOrders} events={[]} demo live={false}
    ready={{ database: false, login: false, shopify: false, whatsapp: false, consent: false, scheduler: false }} />;
}
