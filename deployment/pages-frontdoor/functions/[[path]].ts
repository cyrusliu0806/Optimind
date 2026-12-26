interface Env {
  OPTIMIND: Fetcher;
}

export const onRequest: PagesFunction<Env> = async (context) =>
  context.env.OPTIMIND.fetch(context.request);
