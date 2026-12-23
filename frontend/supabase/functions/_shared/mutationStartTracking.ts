const MUTATING_RPC_NAMES = new Set([
  "create_my_appointment",
  "admin_create_client_appointment",
  "cancel_my_appointment",
  "reschedule_my_appointment",
  "admin_delete_appointment",
  "admin_restore_cancelled_appointment_as_completed",
  "admin_swap_appointments",
  "admin_create_waitlist_request",
  "create_my_waitlist_request",
  "admin_cancel_waitlist_request",
  "cancel_my_waitlist_request",
  "update_my_client_profile",
  "mark_appointment_confirmation_sent",
  "mark_client_notification_read",
  "mark_all_client_notifications_read",
  "set_client_profile_photo_path",
]);

const MUTATING_QUERY_METHODS = new Set(["insert", "update", "upsert", "delete"]);

function wrapQuery<T extends object>(query: T, onWriteStart: () => void): T {
  let isMutation = false;
  let proxy: T;
  proxy = new Proxy(query, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        if (typeof property === "string" && MUTATING_QUERY_METHODS.has(property)) {
          isMutation = true;
        }
        if (property === "then" && isMutation) onWriteStart();
        const result = value.apply(target, args);
        return result === target ? proxy : result;
      };
    },
  });
  return proxy;
}

function wrapStorageFrom<T extends object>(storage: T, onWriteStart: () => void): T {
  return new Proxy(storage, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "from" && typeof value === "function") {
        return (...args: unknown[]) => {
          const bucket = value.apply(target, args) as object;
          return new Proxy(bucket, {
            get(bucketTarget, bucketProperty) {
              const bucketValue = Reflect.get(bucketTarget, bucketProperty, bucketTarget);
              if (
                (bucketProperty === "upload" || bucketProperty === "remove") &&
                typeof bucketValue === "function"
              ) {
                return (...bucketArgs: unknown[]) => {
                  onWriteStart();
                  return bucketValue.apply(bucketTarget, bucketArgs);
                };
              }
              return typeof bucketValue === "function"
                ? bucketValue.bind(bucketTarget)
                : bucketValue;
            },
          });
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * Marks an action as started at its first actual side-effecting client call.
 * Argument parsing and read-only preconditions therefore fail while the
 * pending action can still safely remain pending.
 */
export function trackMutationStart<T extends object>(
  client: T,
  onWriteStart: () => void,
): T {
  return new Proxy(client, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "from" && typeof value === "function") {
        return (...args: unknown[]) =>
          wrapQuery(value.apply(target, args) as object, onWriteStart);
      }
      if (property === "rpc" && typeof value === "function") {
        return (name: string, ...args: unknown[]) => {
          if (MUTATING_RPC_NAMES.has(name)) onWriteStart();
          return value.call(target, name, ...args);
        };
      }
      if (property === "storage" && value && typeof value === "object") {
        return wrapStorageFrom(value, onWriteStart);
      }
      if (property === "functions" && value && typeof value === "object") {
        return new Proxy(value, {
          get(functionTarget, functionProperty) {
            const functionValue = Reflect.get(functionTarget, functionProperty, functionTarget);
            if (functionProperty === "invoke" && typeof functionValue === "function") {
              return (name: string, ...args: unknown[]) => {
                if (name === "admin-reset-client-password") onWriteStart();
                return functionValue.call(functionTarget, name, ...args);
              };
            }
            return typeof functionValue === "function"
              ? functionValue.bind(functionTarget)
              : functionValue;
          },
        });
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
