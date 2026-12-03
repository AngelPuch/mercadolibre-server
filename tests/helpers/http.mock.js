const createMockReq = (overrides = {}) => {
  const {
    headers = {},
    params = {},
    query = {},
    ip = "127.0.0.1",
    bitacora = jest.fn().mockResolvedValue(undefined),
    ...rest
  } = overrides;

  const normalizedHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    normalizedHeaders[key.toLowerCase()] = value;
  }

  const getHeader = (name) => normalizedHeaders[String(name).toLowerCase()];

  const req = {
    headers: normalizedHeaders,
    header: jest.fn(getHeader),
    get: jest.fn(getHeader),
    body: Object.prototype.hasOwnProperty.call(overrides, "body")
      ? overrides.body
      : {},
    params: { ...params },
    query: { ...query },
    ip,
    socket: { remoteAddress: ip },
    connection: { remoteAddress: ip },
    bitacora,
    ...rest,
  };

  return req;
};

const createMockRes = () => {
  const headers = {};
  let finishListeners = [];

  const notifyFinish = () => {
    const listeners = finishListeners;
    finishListeners = [];
    for (const listener of listeners) {
      listener();
    }
  };

  const res = {
    statusCode: 200,
    body: undefined,
    headers,
    headersSent: false,
    _onFinish: (listener) => {
      finishListeners.push(listener);
    },
    getHeader: (name) => headers[String(name).toLowerCase()],
  };

  const setHeaderImpl = jest.fn((name, value) => {
    headers[String(name).toLowerCase()] = value;
    return res;
  });

  res.status = jest.fn((code) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((payload) => {
    res.body = payload;
    res.headersSent = true;
    notifyFinish();
    return res;
  });
  res.send = jest.fn((payload) => {
    res.body = payload;
    res.headersSent = true;
    notifyFinish();
    return res;
  });
  res.header = setHeaderImpl;
  res.set = setHeaderImpl;
  res.setHeader = setHeaderImpl;
  res.contentType = jest.fn((type) => {
    headers["content-type"] = type;
    return res;
  });

  return res;
};

const executeStep = (middleware, req, res) =>
  new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    res._onFinish(() => done({ nextCalled: false, error: null }));

    const next = (err) => {
      done({ nextCalled: true, error: err || null });
    };

    try {
      const maybePromise = middleware(req, res, next);
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(
          () => {
            if (!settled && res.headersSent) {
              done({ nextCalled: false, error: null });
            }
          },
          (err) => done({ nextCalled: false, error: err }),
        );
      }
    } catch (err) {
      done({ nextCalled: false, error: err });
    }
  });

const runMiddlewares = async (middlewares, req, res) => {
  const flatChain = middlewares.flat(Infinity);
  for (const middleware of flatChain) {
    const result = await executeStep(middleware, req, res);
    if (result.error) {
      return { completed: false, error: result.error, req, res };
    }
    if (!result.nextCalled) {
      return { completed: false, error: null, req, res };
    }
  }
  return { completed: true, error: null, req, res };
};

module.exports = {
  createMockReq,
  createMockRes,
  runMiddlewares,
};
