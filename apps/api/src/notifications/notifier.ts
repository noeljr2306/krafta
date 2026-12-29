export interface Message {
  to: string;
  subject: string;
  /** Plain text. It can contain names that users chose, so it must never be sent as HTML. */
  text: string;
}

/** Delivers one message to one person. Must throw when it was not accepted, without the address in the error. */
export abstract class Notifier {
  abstract send(message: Message): Promise<void>;
}
