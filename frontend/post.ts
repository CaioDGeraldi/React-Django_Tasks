import { router } from "@inertiajs/react";

type Data = Record<string, unknown>;

export function post(
  url: string,
  data: Data = {},
  options: { preserveScroll?: boolean } = {},
) {
  return new Promise<Data>((resolve, reject) => {
    router.post(url, data as never, {
      preserveScroll: options.preserveScroll ?? true,
      onSuccess: (page) =>
        Object.keys(page.props.errors ?? {}).length
          ? reject(page.props.errors)
          : resolve(page.props),
      onError: (errors) => reject(errors),
      onNetworkError: () => reject(),
    });
  });
}
