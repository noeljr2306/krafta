import { Module } from "@nestjs/common";

import { PaymentProvider } from "./payment-provider.js";
import { PaymentsService } from "./payments.service.js";
import { SimulatedPaymentProvider } from "./simulated-provider.js";

@Module({
  providers: [PaymentsService, { provide: PaymentProvider, useClass: SimulatedPaymentProvider }],
  exports: [PaymentsService],
})
export class PaymentsModule {}
