declare module "smpp" {
  import { EventEmitter } from "events";
  import { Socket, Server as NetServer } from "net";

  export interface PDU {
    command_length?: number;
    command_id?: number;
    command_status?: number;
    sequence_number?: number;
    command?: string;
    system_id?: string;
    password?: string;
    system_type?: string;
    interface_version?: number;
    addr_ton?: number;
    addr_npi?: number;
    address_range?: string;
    service_type?: string;
    source_addr_ton?: number;
    source_addr_npi?: number;
    source_addr?: string;
    dest_addr_ton?: number;
    dest_addr_npi?: number;
    destination_addr?: string;
    esm_class?: number;
    protocol_id?: number;
    priority_flag?: number;
    schedule_delivery_time?: string;
    validity_period?: string;
    registered_delivery?: number;
    replace_if_present_flag?: number;
    data_coding?: number;
    sm_default_msg_id?: number;
    sm_length?: number;
    short_message?: { message?: string } | string | Buffer;
    message_payload?: string | Buffer;
    message_id?: string;
    [key: string]: any;
    response(options?: Partial<PDU>): PDU;
  }

  export interface SessionOptions {
    socket?: Socket;
    auto_enquire_link_period?: number;
    [key: string]: any;
  }

  export class Session extends EventEmitter {
    constructor(options?: SessionOptions);
    socket: Socket;
    remoteAddress: string | null;
    remotePort: number | null;
    sequence: number;
    paused: boolean;
    closed: boolean;
    send(pdu: PDU, responseCallback?: (pdu: PDU) => void, sendCallback?: () => void): void;
    deliver_sm(pdu: Partial<PDU>, callback?: (pdu: PDU) => void): void;
    submit_sm(pdu: Partial<PDU>, callback?: (pdu: PDU) => void): void;
    enquire_link(callback?: (pdu: PDU) => void): void;
    unbind(callback?: () => void): void;
    close(callback?: () => void): void;
    destroy(): void;
    pause(): void;
    resume(): void;

    on(event: "bind_transceiver" | "bind_transmitter" | "bind_receiver", listener: (pdu: PDU) => void): this;
    on(event: "submit_sm", listener: (pdu: PDU) => void): this;
    on(event: "enquire_link", listener: (pdu: PDU) => void): this;
    on(event: "unbind", listener: (pdu: PDU) => void): this;
    on(event: "close", listener: () => void): this;
    on(event: "error", listener: (error: Error) => void): this;
    on(event: "pdu", listener: (pdu: PDU) => void): this;
    on(event: string, listener: (...args: any[]) => void): this;
  }

  export interface ServerOptions {
    [key: string]: any;
  }

  export class Server extends NetServer {
    constructor(options?: ServerOptions, listener?: (session: Session) => void);
  }

  export function createServer(options?: ServerOptions | ((session: Session) => void), listener?: (session: Session) => void): Server;
  export function createSession(options?: SessionOptions): Session;
  export function connect(options: any, callback?: () => void): Session;

  // Command status constants
  export const ESME_ROK = 0x00000000;
  export const ESME_RINVMSGLEN = 0x00000001;
  export const ESME_RINVCMDLEN = 0x00000002;
  export const ESME_RINVCMDID = 0x00000003;
  export const ESME_RINVBNDSTS = 0x00000004;
  export const ESME_RALYBND = 0x00000005;
  export const ESME_RINVPRTFLG = 0x00000006;
  export const ESME_RINVREGDLVFLG = 0x00000007;
  export const ESME_RSYSERR = 0x00000008;
  export const ESME_RINVSRCADR = 0x0000000A;
  export const ESME_RINVDSTADR = 0x0000000B;
  export const ESME_RINVMSGID = 0x0000000C;
  export const ESME_RBINDFAIL = 0x0000000D;
  export const ESME_RINVPASWD = 0x0000000E;
  export const ESME_RINVSYSID = 0x0000000F;
  export const ESME_RCANCELFAIL = 0x00000011;
  export const ESME_RREPLACEFAIL = 0x00000013;
  export const ESME_RMSGQFUL = 0x00000014;
  export const ESME_RINVSERTYP = 0x00000015;
  export const ESME_RSUBMITFAIL = 0x00000045;
  export const ESME_RNOTALLWD = 0x00000053;
  export const ESME_RDSTDENIED = 0x00000054;
  export const ESME_RTHROTTLED = 0x00000058;
  export const ESME_RDELIVERYFAILURE = 0x000000FE;
  export const ESME_RUNKNOWNERR = 0x000000FF;
  export const ESME_RSERTYPUNAUTH = 0x00000100;
  export const ESME_RPROHIBITED = 0x00000101;
  export const ESME_RSERTYPUNAVAIL = 0x00000102;
  export const ESME_RSERTYPDENIED = 0x00000103;

  export const errors: Record<string, number>;
  export const encodings: Record<string, any>;
  export const gsmCoder: any;
}
