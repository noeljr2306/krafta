import { Global, Module, type OnModuleDestroy } from "@nestjs/common";

import { Env } from "../config/env.js";
import { ObjectStore } from "./object-store.js";

@Global()
@Module({
  providers: [{ provide: ObjectStore, useFactory: (env: Env) => new ObjectStore(env), inject: [Env] }],
  exports: [ObjectStore],
})
export class FilesModule implements OnModuleDestroy {
  constructor(private readonly store: ObjectStore) {}

  onModuleDestroy(): void {
    this.store.close();
  }
}
