import net from "node:net";

/** Clear only Redis database 1, which this suite uses for its own rate limits. */
export default function flushE2eRedis(): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(6379, "127.0.0.1");
    const chunks: Buffer[] = [];
    socket.on("error", () => {
      reject(
        new Error(
          "Redis is not accepting connections on 127.0.0.1:6379. The regression suite needs the local Redis.",
        ),
      );
    });
    socket.on("data", (chunk) => {
      chunks.push(chunk);
      const text = Buffer.concat(chunks).toString("utf8");
      if (text.split("+OK").length >= 3) {
        socket.end();
        resolve();
      }
    });
    socket.write("SELECT 1\r\nFLUSHDB\r\n");
  });
}
