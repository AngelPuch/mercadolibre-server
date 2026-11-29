const fs = require("fs");
const multer = require("multer");
const requestIp = require("request-ip");
const ClaimTypes = require("../config/claimtypes");

const errorHandler = (error, req, res, next) => {
  const isJsonSyntaxError =
    error instanceof SyntaxError && error.status === 400 && "body" in error;
  const isMulterError = error instanceof multer.MulterError;
  const isFileSizeLimitError =
    isMulterError && error.code === "LIMIT_FILE_SIZE";
  const isPublicRegistration = req.registroPublico === true;
  const isCartRequest = req.carritoPrivado === true;
  const isOrderRequest = req.pedidoPrivado === true;
  const isRateLimitError = error.statusCode === 429 || error.status === 429;
  const isRegistrationInputError =
    isPublicRegistration && error.status >= 400 && error.status < 500;

  let statusCode = error.statusCode || 500;
  if (isJsonSyntaxError || isRegistrationInputError || isMulterError) {
    statusCode = 400;
  }
  if (isFileSizeLimitError) {
    statusCode = 413;
  }
  if (isRateLimitError) {
    statusCode = 429;
  }

  let responseMessage = isJsonSyntaxError
    ? "The request body does not contain valid JSON."
    : "Unable to process the request. Please try again later.";

  if (isFileSizeLimitError) {
    responseMessage =
      "The uploaded file exceeds the maximum allowed size of 2 MB.";
  } else if (isMulterError) {
    responseMessage = error.message || "Invalid file upload request.";
  }

  const clientIp =
    isPublicRegistration || isRateLimitError
      ? req.ip
      : requestIp.getClientIp(req);
  let userEmail = "Anonymous";
  if (req.decodedToken) {
    userEmail = req.decodedToken[ClaimTypes.Name];
  }

  let logDetail = error.message || responseMessage;
  if (isPublicRegistration) logDetail = "Error in public registration.";
  if (isCartRequest && statusCode >= 500)
    logDetail = "Error processing the cart.";
  if (isOrderRequest && statusCode >= 500)
    logDetail = "Error confirming the order.";
  if (isRateLimitError) logDetail = "Rate limit exceeded.";

  fs.appendFile(
    "log/log.txt",
    `${new Date()} - ${statusCode} - ${clientIp} - ${userEmail} - ${logDetail}\n`,
    (logWriteError) => {
      if (logWriteError) console.error(logWriteError);
    },
  );

  if (isRateLimitError) {
    return res.status(429).json({
      message: "Too many requests. Please try again later.",
    });
  }

  if (isCartRequest && statusCode >= 500) {
    return res.status(statusCode).json({
      message: "Unable to process the cart. Please try again later.",
    });
  }

  if (isOrderRequest && statusCode >= 500) {
    return res.status(statusCode).json({
      message: "Unable to confirm the order. Please try again later.",
    });
  }

  if (isPublicRegistration) {
    const registrationErrorMessages = {
      400: "The registration request is not valid.",
      409: "The email address is already registered.",
      503: "Registration is currently unavailable. Please try again later.",
    };
    return res.status(statusCode).json({
      message:
        registrationErrorMessages[statusCode] ||
        "Unable to complete registration. Please try again later.",
    });
  }

  if (statusCode >= 400 && statusCode < 500) {
    if (!isJsonSyntaxError && !isMulterError) {
      responseMessage = error.message || responseMessage;
    }
    return res.status(statusCode).json({
      status: statusCode,
      message: responseMessage,
    });
  }

  if (process.env.NODE_ENV === "development") {
    responseMessage = error.message || responseMessage;
    res.status(statusCode).json({
      status: statusCode,
      message: responseMessage,
      stack: error.stack,
    });
  } else {
    res.status(statusCode).send({ message: responseMessage });
  }
};

module.exports = errorHandler;