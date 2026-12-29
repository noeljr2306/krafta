import { Global, Module, type OnApplicationShutdown } from "@nestjs/common";

import { Env } from "../config/env.js";
import { ObjectStore } from "./object-store.js";

@Global()
@Module({
  providers: [{ provide: ObjectStore, useFactory: (env: Env) => new ObjectStore(env), inject: [Env] }],
  exports: [ObjectStore],
})
export class FilesModule implements OnApplicationShutdown {
  constructor(private readonly store: ObjectStore) {}

  /** After the last request, which may be an upload. */
  onApplicationShutdown(): void {
    this.store.close();
  }
}
